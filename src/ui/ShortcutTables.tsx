import { SHORTCUT_GROUPS } from './shortcuts'

/** Every key in tables, from `SHORTCUT_GROUPS` (tools from `tools.ts`): in „Tastenkürzel“ and in the help (T26.17). */
export function ShortcutTables({ singleKeys }: { singleKeys: boolean }) {
  return (
    <div className="shortcuts-tables">
      {SHORTCUT_GROUPS.map(group => (
        <table key={group.title} className="shortcuts-table">
          <caption>{group.title}</caption>
          <thead className="visually-hidden"><tr><th scope="col">Taste</th><th scope="col">Wirkung</th></tr></thead>
          <tbody>
            {group.rows.map(row => (
              <tr key={`${row.keys.join('+')}${row.sequence ? '-then' : ''}`} data-off={row.singleKey && !singleKeys ? '' : undefined}>
                <th scope="row">
                  {row.keys.map((key, index) => <span key={index}>{index > 0 && <span className="shortcuts-plus">{row.sequence ? 'dann' : '+'}</span>}<kbd>{key}</kbd></span>)}
                </th>
                <td>{row.label}{row.singleKey && !singleKeys && <span className="shortcuts-off"> · aus</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}
