import { useTranslation } from '../../i18n/useTranslation';
import './Table.css';

export function Table({
  caption,
  columns = [],
  data = [],
  rowKey = 'id',
  emptyMessage,
  className = '',
}) {
  const { t } = useTranslation();
  const resolvedEmpty = emptyMessage || t('common.noRecords');

  return (
    <div className={`ui-table-wrap ${className}`} role="region" aria-label={caption || 'Data table'} tabIndex={0}>
      <table className="ui-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col" className={col.align ? `ui-table--${col.align}` : ''}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="ui-table__empty">
                {resolvedEmpty}
              </td>
            </tr>
          ) : (
            data.map((row, idx) => {
              const key = typeof rowKey === 'function' ? rowKey(row, idx) : row[rowKey] ?? idx;
              return (
                <tr key={key}>
                  {columns.map((col) => (
                    <td key={col.key} className={col.align ? `ui-table--${col.align}` : ''}>
                      {col.render ? col.render(row) : row[col.key]}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
