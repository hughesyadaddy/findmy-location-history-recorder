import clsx from "clsx";

type Props = { className?: string; "aria-hidden"?: boolean };

export function Skeleton({ className }: Props) {
  return <div className={clsx("c2-skeleton", className)} aria-hidden />;
}