import type { SVGProps } from "react";

/**
 * Custom PDF Shrink icon in the same 24px / 2px-stroke visual language as the
 * Lucide icons used across the rest of the app: a document with two inward
 * arrows representing compression.
 */
export function PdfShrinkIcon({
  className,
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" />
      <path d="M14 2v5h5" />
      <path d="M8 14h3" />
      <path d="M9.5 12.5 11 14l-1.5 1.5" />
      <path d="M16 14h-3" />
      <path d="M14.5 12.5 13 14l1.5 1.5" />
    </svg>
  );
}

export default PdfShrinkIcon;
