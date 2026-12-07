// Marketing pages each render their own header and section navigation
// (components/marketing/marketing-page.tsx), so this group layout simply
// passes its pages through.
export default function MarketingOverviewLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
