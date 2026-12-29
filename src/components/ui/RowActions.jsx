import { Check, Pencil, Trash2, X } from 'lucide-react'

// The Action buttons of a saved row: Edit and Delete, and while editing Save
// and Cancel. A handler left out leaves its button out.
export default function RowActions({ editing, busy, disabled, onEdit, onSave, onCancel, onDelete, deleteTitle = 'Delete', editLabel = 'Edit' }) {
  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {editing ? (
        <>
          {onSave && (
            <button type="button" onClick={onSave} disabled={busy || disabled}
              className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 rounded-lg disabled:opacity-40">
              <Check size={12} /> {busy ? 'Saving…' : 'Save'}
            </button>
          )}
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy} title="Cancel" aria-label="Cancel"
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-40">
              <X size={14} />
            </button>
          )}
        </>
      ) : (
        <>
          {onEdit && (
            <button type="button" onClick={onEdit} disabled={busy || disabled}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg disabled:opacity-40">
              <Pencil size={12} /> {editLabel}
            </button>
          )}
          {onDelete && (
            <button type="button" onClick={onDelete} disabled={busy || disabled} title={deleteTitle} aria-label={deleteTitle}
              className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 disabled:opacity-40">
              <Trash2 size={14} />
            </button>
          )}
        </>
      )}
    </div>
  )
}
