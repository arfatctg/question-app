export default function PrintLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="min-h-dvh bg-[#eef0f2] print:bg-white">{children}</div>;
}
