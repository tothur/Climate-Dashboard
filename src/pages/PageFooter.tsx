export interface PageFooterProps {
  credit: string;
  mode: string;
  updated: string;
}

export function PageFooter({ credit, mode, updated }: PageFooterProps) {
  return (
    <footer className="ov-page-footer">
      <span>{credit}</span>
      <span>{mode}</span>
      <span>{updated}</span>
    </footer>
  );
}
