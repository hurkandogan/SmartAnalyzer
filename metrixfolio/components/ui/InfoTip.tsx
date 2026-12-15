'use client';

import React, { useState } from 'react';
import { FiInfo } from 'react-icons/fi';

export function InfoTip({
  text,
  align = 'left',
}: {
  text: string;
  align?: 'left' | 'right' | 'center';
}) {
  const [open, setOpen] = useState(false);
  const posCls =
    align === 'right'
      ? 'right-0'
      : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'left-0';

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
        aria-label="Bilgi"
        className="inline-flex items-center justify-center text-base-content/50 hover:text-primary focus:text-primary transition-colors cursor-help p-0.5"
      >
        <FiInfo className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          className={`absolute bottom-full mb-2 ${posCls} z-50 w-64 sm:w-72 p-2.5 rounded-xl bg-base-100 text-base-content border border-base-content/20 shadow-2xl text-[11px] font-sans font-normal normal-case tracking-normal leading-relaxed text-left pointer-events-none`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
