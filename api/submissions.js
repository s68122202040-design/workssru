import { getDriveFiles, DEFAULT_FOLDER_ID } from '../src/driveService.js';
import {
  buildSubmissionReport,
  loadStudentRoster,
  loadAssignmentRoster,
} from '../src/submissionService.js';

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1' || req.query?.refresh === '1';

    const data = await getDriveFiles({
      folderId: DEFAULT_FOLDER_ID,
      forceRefresh,
    });

    const [roster, assignments] = await Promise.all([loadStudentRoster(), loadAssignmentRoster()]);
    const report = buildSubmissionReport({
      files: data.files || [],
      folders: data.folders || [],
      roster,
      assignments,
      folderName: data.folderName || '',
      folderUrl: data.folderUrl || '',
      syncedAt: data.syncedAt || null,
      fromCache: Boolean(data.fromCache),
    });

    res.statusCode = 200;
    res.end(JSON.stringify(report));
  } catch (err) {
    console.error('Vercel /api/submissions error:', err);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: err.message || 'Failed to build submission report' }));
  }
}
