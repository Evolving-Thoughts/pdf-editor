import { SHORTCUT_GROUPS } from './shortcuts'
import { t } from '../i18n'

/** Every key in tables, from `SHORTCUT_GROUPS` (tools from `tools.ts`): in „Tastenkürzel“ and in the help (T26.17). */
export function ShortcutTables({ singleKeys }: { singleKeys: boolean }) {
  return (
    <div className="shortcuts-tables">
      {SHORTCUT_GROUPS.map(group => (
        <table key={group.title} className="shortcuts-table">
          <caption>{group.title}</caption>
          <thead className="visually-hidden"><tr><th scope="col">{t.app.shortcuts.keyColumn}</th><th scope="col">{t.app.shortcuts.effectColumn}</th></tr></thead>
          <tbody>
            {group.rows.map(row => (
              <tr key={`${row.keys.join('+')}${row.sequence ? '-then' : ''}`} data-off={row.singleKey && !singleKeys ? '' : undefined}>
                <th scope="row">
                  {row.keys.map((key, index) => <span key={index}>{index > 0 && <span className="shortcuts-plus">{row.sequence ? t.app.shortcuts.then : '+'}</span>}<kbd>{key}</kbd></span>)}
                </th>
                <td>{row.label}{row.singleKey && !singleKeys && <span className="shortcuts-off">{t.app.shortcuts.off}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}
