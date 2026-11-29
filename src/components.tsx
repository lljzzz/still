import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import {
  Check,
  EyeOff,
  Lock,
  MousePointer2,
  Pin,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { type WidgetConfig, type WidgetPatch } from "./model";

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 10v12M16 6v20M24 10v12"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="toggle"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
    >
      <span />
    </button>
  );
}
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented-field">
      <span>{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="select-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="range-field">
      <span className="field-label">
        <span>{label}</span>
        <output>
          {Math.round(value * 100) / 100}
          <span>{unit}</span>
        </output>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={
          {
            "--range-progress": `${((value - min) / (max - min)) * 100}%`,
          } as CSSProperties
        }
      />
    </label>
  );
}
export function ToggleRow({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="toggle-row">
      <div>
        <span>{label}</span>
        {detail && <p>{detail}</p>}
      </div>
      <Toggle label={label} checked={checked} onChange={onChange} />
    </div>
  );
}
export function ContextMenu({
  x,
  y,
  widget,
  patch,
  edit,
  close,
}: {
  x: number;
  y: number;
  widget: WidgetConfig;
  patch: (patch: WidgetPatch) => void;
  edit: () => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.querySelector("button")?.focus();
    const dismiss = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", dismiss);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      previous?.focus();
    };
  }, [close]);
  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label="Widget actions"
      style={{ left: x, top: y }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const buttons = Array.from(ref.current!.querySelectorAll("button"));
          const i = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          buttons[
            (i + (e.key === "ArrowDown" ? 1 : buttons.length - 1)) %
              buttons.length
          ].focus();
        }
      }}
    >
      <div className="context-label">{widget.name}</div>
      <button
        role="menuitemcheckbox"
        aria-checked={widget.clickThrough}
        onClick={() => {
          patch({ clickThrough: !widget.clickThrough });
          close();
        }}
      >
        <MousePointer2 size={15} />
        Click-through{widget.clickThrough && <Check size={14} />}
      </button>
      <button
        role="menuitemcheckbox"
        aria-checked={widget.alwaysOnTop}
        onClick={() => {
          patch({ alwaysOnTop: !widget.alwaysOnTop });
          close();
        }}
      >
        <Pin size={15} />
        Always on top{widget.alwaysOnTop && <Check size={14} />}
      </button>
      <button
        role="menuitemcheckbox"
        aria-checked={widget.locked}
        onClick={() => {
          patch({ locked: !widget.locked });
          close();
        }}
      >
        <Lock size={15} />
        Lock position{widget.locked && <Check size={14} />}
      </button>
      <div className="menu-rule" />
      <button
        role="menuitem"
        onClick={() => {
          edit();
          close();
        }}
      >
        <SlidersHorizontal size={15} />
        Appearance editor
      </button>
      <button
        role="menuitem"
        onClick={() => {
          patch({ enabled: false });
          close();
        }}
      >
        <EyeOff size={15} />
        Hide widget
      </button>
    </div>
  );
}
export function Dialog({
  children,
  title,
  close,
  className = "",
}: {
  children: ReactNode;
  title: string;
  close: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Landscape({ light = false }: { light?: boolean }) {
  return (
    <svg
      className="landscape"
      viewBox="0 0 900 700"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor={light ? "#b5b6a6" : "#48534b"} />
          <stop offset="1" stopColor={light ? "#d6d2bd" : "#788373"} />
        </linearGradient>
        <linearGradient id="ridge" x2=".5" y2="1">
          <stop stopColor={light ? "#9b9d8b" : "#515e50"} />
          <stop offset="1" stopColor={light ? "#666f5f" : "#253c32"} />
        </linearGradient>
        <linearGradient id="dune" x2=".7" y2="1">
          <stop stopColor={light ? "#929782" : "#344a3a"} />
          <stop offset="1" stopColor={light ? "#464e40" : "#17281f"} />
        </linearGradient>
        <filter id="grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".7"
            numOctaves="3"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncA type="linear" slope=".08" />
          </feComponentTransfer>
        </filter>
      </defs>
      <path fill="url(#sky)" d="M0 0h900v700H0z" />
      <circle
        cx="680"
        cy="135"
        r="47"
        fill={light ? "#eee6c9" : "#c1c7a9"}
        opacity=".65"
      />
      <path
        d="M-100 440C180 410 240 190 420 270S720 480 1000 220V700H-100Z"
        fill="url(#ridge)"
      />
      <path
        d="M-100 500C70 320 240 430 470 450S790 400 980 510V700H-100Z"
        fill="url(#dune)"
      />
      <path
        d="M-100 720C180 490 510 520 1030 680V800H-100Z"
        fill={light ? "#3e483b" : "#19281f"}
      />
      <path
        d="M-100 500C70 320 240 430 470 450S790 400 980 510"
        fill="none"
        stroke="#d8ddbf"
        strokeOpacity=".12"
      />
      <path fill="#fff" filter="url(#grain)" d="M0 0h900v700H0z" />
    </svg>
  );
}
