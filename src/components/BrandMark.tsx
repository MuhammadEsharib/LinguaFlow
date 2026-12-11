import React from 'react';

export function BrandMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="9" fill="#A2442D" />
      <path
        d="M11.5 13C11.5 11.6193 12.6193 10.5 14 10.5H26C27.3807 10.5 28.5 11.6193 28.5 13V22.5C28.5 23.8807 27.3807 25 26 25H18.5L13.5 29.2V25H14C12.6193 25 11.5 23.8807 11.5 22.5V13Z"
        fill="#FAF7F2"
      />
      <path
        d="M15.5 16.5H24.5"
        stroke="#A2442D"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M15.5 20.2H21.2"
        stroke="#8F4B38"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}
