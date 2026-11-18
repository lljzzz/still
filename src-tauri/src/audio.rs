//! Captures what the speakers are playing (WASAPI loopback) and turns it into
//! levels, frequency bands and a waveform for music-reactive widgets.
//! Capture only runs while a visible widget or preview asks for it.
use serde::Serialize;
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};

pub const BANDS: usize = 48;
const WAVE_POINTS: usize = 128;
const FFT_SIZE: usize = 2048;
const FRAME: Duration = Duration::from_millis(33);

/// Which webviews currently want audio, keyed by label.
#[derive(Default)]
pub struct AudioDemand(pub Mutex<BTreeMap<String, bool>>);

#[derive(Clone, Serialize, Default)]
pub struct AudioFrame {
    /// Loudness, 0–1.
    pub level: f32,
    /// Highest absolute sample in the frame, 0–1.
    pub peak: f32,
    /// Log-spaced bands from 40 Hz to 16 kHz, 0–1, quick to rise and slower to fall.
    pub bands: Vec<f32>,
    /// The most recent samples, -1–1.
    pub wave: Vec<f32>,
}

struct Shared {
    samples: VecDeque<f32>,
    sample_rate: u32,
    received: Instant,
}

pub fn spawn<R: tauri::Runtime>(app: tauri::AppHandle<R>, wanted: impl Fn(&tauri::AppHandle<R>) -> bool + Send + 'static) {
    std::thread::spawn(move || {
        let shared = Arc::new(Mutex::new(Shared {
            samples: VecDeque::with_capacity(FFT_SIZE * 2),
            sample_rate: 48_000,
            received: Instant::now(),
        }));
        let mut stream: Option<cpal::Stream> = None;
        let mut retry_at = Instant::now();
        let mut smooth = AudioFrame {
            bands: vec![0.0; BANDS],
            ..Default::default()
        };
        let mut silent_frames = 0u32;
        loop {
            std::thread::sleep(FRAME);
            if !wanted(&app) {
                if stream.take().is_some() {
                    smooth = AudioFrame { bands: vec![0.0; BANDS], ..Default::default() };
                }
                continue;
            }
            if stream.is_none() && Instant::now() >= retry_at {
                match open(shared.clone()) {
                    Ok(s) => stream = Some(s),
                    Err(error) => {
                        retry_at = Instant::now() + Duration::from_secs(5);
                        let _ = app.emit("engine-error", format!("Audio capture is unavailable: {error}"));
                    }
                }
            }
            let frame = {
                let mut s = shared.lock().unwrap();
                // Loopback delivers nothing while nothing plays, so fall back to silence.
                if s.received.elapsed() > Duration::from_millis(150) {
                    s.samples.clear();
                }
                analyze(&s.samples, s.sample_rate, &mut smooth)
            };
            // After a few silent frames, stop sending until sound returns.
            silent_frames = if frame.peak < 1e-4 { silent_frames + 1 } else { 0 };
            if silent_frames < 30 || silent_frames % 15 == 0 {
                let _ = app.emit("audio", &frame);
            }
        }
    });
}

fn open(shared: Arc<Mutex<Shared>>) -> Result<cpal::Stream, String> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or("no playback device")?;
    let supported = device.default_output_config().map_err(|e| e.to_string())?;
    let channels = supported.channels().max(1) as usize;
    let format = supported.sample_format();
    shared.lock().unwrap().sample_rate = supported.sample_rate();
    let config: cpal::StreamConfig = supported.into();
    let push = move |mono: &mut dyn Iterator<Item = f32>| {
        let mut s = shared.lock().unwrap();
        for v in mono {
            s.samples.push_back(v);
        }
        let excess = s.samples.len().saturating_sub(FFT_SIZE * 2);
        s.samples.drain(..excess);
        s.received = Instant::now();
    };
    let on_error = |_e: cpal::Error| {};
    // On WASAPI an output device opened for input records in loopback mode.
    let stream = match format {
        cpal::SampleFormat::F32 => device.build_input_stream::<f32, _, _>(
            config,
            move |data, _| push(&mut data.chunks(channels).map(|c| c.iter().sum::<f32>() / c.len() as f32)),
            on_error,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream::<i16, _, _>(
            config,
            move |data, _| {
                push(&mut data.chunks(channels).map(|c| {
                    c.iter().map(|&v| v as f32 / 32768.0).sum::<f32>() / c.len() as f32
                }))
            },
            on_error,
            None,
        ),
        cpal::SampleFormat::I32 => device.build_input_stream::<i32, _, _>(
            config,
            move |data, _| {
                push(&mut data.chunks(channels).map(|c| {
                    c.iter().map(|&v| v as f32 / 2147483648.0).sum::<f32>() / c.len() as f32
                }))
            },
            on_error,
            None,
        ),
        other => return Err(format!("unsupported sample format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

fn analyze(samples: &VecDeque<f32>, sample_rate: u32, smooth: &mut AudioFrame) -> AudioFrame {
    let n = FFT_SIZE;
    let available = samples.len().min(n);
    let mut re = vec![0f32; n];
    let mut im = vec![0f32; n];
    let start = samples.len() - available;
    let mut peak = 0f32;
    let mut energy = 0f32;
    for (i, &v) in samples.iter().skip(start).enumerate() {
        let index = n - available + i;
        let window = 0.5 - 0.5 * (2.0 * std::f32::consts::PI * index as f32 / (n - 1) as f32).cos();
        re[index] = v * window;
        peak = peak.max(v.abs());
        energy += v * v;
    }
    let rms = if available > 0 { (energy / available as f32).sqrt() } else { 0.0 };
    fft(&mut re, &mut im);

    let nyquist = sample_rate as f32 / 2.0;
    let bin_hz = sample_rate as f32 / n as f32;
    let (low, high) = (40f32, 16_000f32.min(nyquist));
    let mut bands = vec![0f32; BANDS];
    for (b, band) in bands.iter_mut().enumerate() {
        let f0 = low * (high / low).powf(b as f32 / BANDS as f32);
        let f1 = low * (high / low).powf((b + 1) as f32 / BANDS as f32);
        let i0 = ((f0 / bin_hz) as usize).clamp(1, n / 2 - 1);
        let i1 = ((f1 / bin_hz) as usize).clamp(i0 + 1, n / 2);
        let mut sum = 0f32;
        for i in i0..i1 {
            sum += (re[i] * re[i] + im[i] * im[i]).sqrt();
        }
        // A full-scale sine peaks at n/4 after the Hann window.
        let magnitude = sum / (i1 - i0) as f32 / (n as f32 / 4.0);
        let db = 20.0 * magnitude.max(1e-9).log10();
        // Higher bands carry less energy in music; tilt them up a little.
        let tilt = 3.0 * (b as f32 / BANDS as f32) * 4.0;
        *band = ((db + tilt + 70.0) / 55.0).clamp(0.0, 1.0);
    }
    let level = ((20.0 * rms.max(1e-9).log10() + 50.0) / 50.0).clamp(0.0, 1.0);

    let rise = |prev: f32, next: f32| if next > prev { next } else { prev * 0.86 + next * 0.14 };
    smooth.level = rise(smooth.level, level);
    smooth.peak = peak.min(1.0);
    for (s, b) in smooth.bands.iter_mut().zip(&bands) {
        *s = rise(*s, *b);
    }
    let wave_start = samples.len().saturating_sub(WAVE_POINTS * 2);
    let mut wave: Vec<f32> = samples.iter().skip(wave_start).step_by(2).copied().collect();
    wave.resize(WAVE_POINTS, 0.0);

    let round = |v: f32| (v * 1000.0).round() / 1000.0;
    AudioFrame {
        level: round(smooth.level),
        peak: round(smooth.peak),
        bands: smooth.bands.iter().map(|&v| round(v)).collect(),
        wave: wave.into_iter().map(round).collect(),
    }
}

/// In-place iterative radix-2 FFT. `re.len()` must be a power of two.
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let angle = -2.0 * std::f32::consts::PI / len as f32;
        let (w_re, w_im) = (angle.cos(), angle.sin());
        for start in (0..n).step_by(len) {
            let (mut c_re, mut c_im) = (1f32, 0f32);
            for k in 0..len / 2 {
                let (a, b) = (start + k, start + k + len / 2);
                let t_re = re[b] * c_re - im[b] * c_im;
                let t_im = re[b] * c_im + im[b] * c_re;
                re[b] = re[a] - t_re;
                im[b] = im[a] - t_im;
                re[a] += t_re;
                im[a] += t_im;
                let next = c_re * w_re - c_im * w_im;
                c_im = c_re * w_im + c_im * w_re;
                c_re = next;
            }
        }
        len <<= 1;
    }
}

/// Whether any webview that asked for audio is currently visible.
pub fn wanted_by<R: tauri::Runtime>(app: &tauri::AppHandle<R>, enabled: impl Fn(&str) -> bool) -> bool {
    let demand = app.state::<AudioDemand>();
    let labels: Vec<String> = demand
        .0
        .lock()
        .unwrap()
        .iter()
        .filter(|(_, on)| **on)
        .map(|(l, _)| l.clone())
        .collect();
    labels.iter().any(|label| {
        if label == "main" {
            app.get_webview_window("main")
                .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
        } else if let Some(id) = label.strip_prefix("widget-") {
            enabled(id)
        } else {
            false
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_tone_lights_up_its_band() {
        let rate = 48_000;
        let samples: VecDeque<f32> = (0..FFT_SIZE)
            .map(|i| 0.5 * (2.0 * std::f32::consts::PI * 1000.0 * i as f32 / rate as f32).sin())
            .collect();
        let mut smooth = AudioFrame { bands: vec![0.0; BANDS], ..Default::default() };
        let frame = analyze(&samples, rate, &mut smooth);
        let loudest = frame
            .bands
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap()
            .0;
        let center = 40f32 * (16_000f32 / 40.0).powf((loudest as f32 + 0.5) / BANDS as f32);
        assert!((700.0..1400.0).contains(&center), "loudest band centered at {center} Hz");
        assert!(frame.level > 0.5 && frame.peak > 0.45);
        assert_eq!(frame.wave.len(), WAVE_POINTS);
    }
    #[test]
    fn silence_is_quiet() {
        let mut smooth = AudioFrame { bands: vec![0.0; BANDS], ..Default::default() };
        let frame = analyze(&VecDeque::new(), 48_000, &mut smooth);
        assert!(frame.bands.iter().all(|&b| b == 0.0) && frame.level == 0.0);
    }
}
