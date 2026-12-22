export function Notice({ children, className = "", ...rest }) {
  return (
    <div {...rest} className={`flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] bg-lemon p-3.5 text-[13px] font-semibold text-lemon-ink ${className}`}>
      {children}
    </div>
  );
}
