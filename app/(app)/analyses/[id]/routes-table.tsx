import type { Route } from "@/parser/result";

export function RoutesTable({ routes, onSelectFile }: { routes: Route[]; onSelectFile: (path: string) => void }) {
  if (routes.length === 0) {
    return <p className="px-3 py-2 text-[11px] text-muted">No route could be read exactly from this repository.</p>;
  }
  return (
    <table className="w-full border-collapse font-mono text-[11px]">
      <thead className="sticky top-0 bg-surface text-left text-muted">
        <tr className="h-6 border-b border-border">
          <th scope="col" className="w-20 px-3 font-medium">Method</th>
          <th scope="col" className="px-3 font-medium">Pattern</th>
          <th scope="col" className="px-3 font-medium">File</th>
        </tr>
      </thead>
      <tbody>
        {routes.map((route) => (
          <tr key={`${route.file}:${route.method}:${route.path}`} className="h-6 border-b border-border hover:bg-surface">
            <td className="px-3">{route.method}</td>
            <td className="px-3 break-all">{route.path}</td>
            <td className="px-3 break-all">
              <button type="button" className="text-left text-muted hover:text-foreground" onClick={() => onSelectFile(route.file)}>
                {route.file}
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
