export const Step = ({ from, to }: { from: string; to: string }) => (
  <span className="cut tab">
    {from} <span className="up-arrow">→</span> {to}
  </span>
);
