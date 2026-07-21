import { google } from "googleapis";
import { pool } from "@workspace/db";

export interface GDriveSettings {
  service_account_json: string;
  root_folder_id: string;
  enabled: boolean;
}

export interface GDriveFolder { id: string; name: string; }
export interface GDriveFile   { id: string; name: string; modifiedTime: string; size: string; }

/** Load Google Drive settings from DB. Returns null if not configured. */
export async function getGDriveSettings(): Promise<GDriveSettings | null> {
  const r = await pool.query(
    `SELECT service_account_json, root_folder_id, enabled FROM gdrive_settings LIMIT 1`
  );
  const row = r.rows[0];
  if (!row || !row.service_account_json || !row.root_folder_id) return null;
  return row as GDriveSettings;
}

/** Build a GoogleAuth client from a service account JSON string. */
export function buildGDriveAuth(serviceAccountJson: string) {
  const credentials = JSON.parse(serviceAccountJson);
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ["https://www.googleapis.com/auth/drive"],
  });
}

/** List immediate subfolder of a Drive folder. */
export async function listGDriveFolders(auth: any, parentId: string): Promise<GDriveFolder[]> {
  const drive = google.drive({ version: "v3", auth });
  const res = await drive.files.list({
    q: `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: "files(id,name)",
    orderBy: "name",
    pageSize: 500,
    supportsAllDrives:        true,
    includeItemsFromAllDrives: true,
  });
  return (res.data.files ?? []).map(f => ({ id: f.id!, name: f.name! }));
}

/** List CSV / TXT / XLSX / XLS files in a Drive folder, newest first. */
export async function listGDriveFiles(auth: any, folderId: string): Promise<GDriveFile[]> {
  const drive = google.drive({ version: "v3", auth });
  const mimeTypes = [
    "text/csv",
    "text/plain",
    "text/tab-separated-values",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
  ];
  const q = `'${folderId}' in parents and (${mimeTypes.map(m => "mimeType='" + m + "'").join(" or ")}) and trashed=false`;
  const res = await drive.files.list({
    q,
    fields: "files(id,name,modifiedTime,size)",
    orderBy: "modifiedTime desc",
    pageSize: 100,
    supportsAllDrives:        true,
    includeItemsFromAllDrives: true,
  });
  return (res.data.files ?? []).map(f => ({
    id:           f.id!,
    name:         f.name!,
    modifiedTime: f.modifiedTime ?? "",
    size:         String(f.size ?? "0"),
  }));
}

/** Download a Drive file and return its content as a Buffer. */
export async function downloadGDriveFile(auth: any, fileId: string): Promise<Buffer> {
  const drive = google.drive({ version: "v3", auth });
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "arraybuffer" }
  );
  return Buffer.from(res.data as ArrayBuffer);
}

/**
 * Find a subfolder by name inside parentId.
 * Creates it if it doesn't exist. Returns the folder ID.
 */
export async function findOrCreateFolder(
  auth: any,
  name: string,
  parentId: string
): Promise<string> {
  const drive = google.drive({ version: "v3", auth });
  const safeName = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const res = await drive.files.list({
    q: `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and name='${safeName}' and trashed=false`,
    fields: "files(id,name)",
    pageSize: 1,
    supportsAllDrives:        true,
    includeItemsFromAllDrives: true,
  });
  if (res.data.files && res.data.files.length > 0) return res.data.files[0].id!;
  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId],
    },
    fields: "id",
    supportsAllDrives: true,
  });
  return created.data.id!;
}

/** Get metadata (id + name) for a single Drive item. */
export async function getDriveItemMeta(auth: any, fileId: string): Promise<{ id: string; name: string }> {
  const drive = google.drive({ version: "v3", auth });
  const res = await drive.files.get({ fileId, fields: "id,name", supportsAllDrives: true });
  return { id: res.data.id!, name: res.data.name! };
}

/** Permanently delete a file from Google Drive (moves to trash then deletes). */
export async function deleteGDriveFile(auth: any, fileId: string): Promise<void> {
  const drive = google.drive({ version: "v3", auth });
  await drive.files.delete({ fileId, supportsAllDrives: true });
}
