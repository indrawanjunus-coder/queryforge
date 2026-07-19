---
name: Google Drive feature
description: Architecture and key decisions for the Google Drive sync feature in FolderManager.
---

## Key decisions

- **Auth**: Service account JSON pasted in Settings → stored in `gdrive_settings` table. No OAuth.
- **Root folder**: Single root folder ID configured in Settings. Each table gets a subfolder auto-created under it.
- **Subfolder ID**: Stored as `gdrive_folder_id` in `table_sync_config`. NULL = auto-create using table name.
- **Sync path**: `syncTableFromFolder` in `folderSync.ts` branches on `source_type === 'gdrive'` → downloads newest file from GDrive into a Buffer, then parses with same `parseFileBuffer` logic as local.
- **ColMapping interface**: Added `staticValue?: string` — it was already used in the sync logic but missing from the type definition. Fix applied.
- **`latest.name` rename**: After refactoring `syncTableFromFolder`, all references to `latest.name` must use `latestName` (the unified variable). One stray reference at the "no matching columns" return was missed and had to be caught by tsc.

**Why:**
- Avoids the OAuth redirect flow complexity for an internal tool.
- Sharing a root folder means one set of Drive permissions covers all tables.

**How to apply:**
- `GET/PUT /settings/gdrive` — manage service account JSON + root folder ID.
- `POST /settings/gdrive/test` — verify connectivity by listing root subfolders.
- `GET /folders/gdrive/browse?folderId=` — folder picker for the UI.
- FolderManager: EnableFolderModal has source_type radio; FolderCard config panel shows conditional local/GDrive section.
- Settings page: Google Drive card with textarea for JSON key, root folder ID input, test button.
