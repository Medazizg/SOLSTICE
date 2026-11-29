/**
 * A content placeholder, rendered as `{{name}}` and highlighted (.ph) so nothing unconfirmed can
 * ship unnoticed. Prices, sizes, dates, names and terms stay placeholders until the developer
 * supplies them — nothing on these pages is invented. Search the codebase for `<Ph>` to list them.
 */
export function Ph({ children }: { children: string }) {
  return <span className="ph">{`{{${children}}}`}</span>;
}
