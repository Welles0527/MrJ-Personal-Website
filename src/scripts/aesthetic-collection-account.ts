import { mountAccountToolbar } from './account-toolbar';
import { callCloudFunction, getCloudSession } from './site-auth';

// The collection is a standalone HTML page. Use the site's session and login dialog.
Object.assign(window, {
  MagicJCollectionAuth: {
    session: getCloudSession,
    async call(data: Record<string, unknown>) {
      const response = await callCloudFunction('aesthetic-collection', data);
      return typeof response.result === 'string' ? JSON.parse(response.result) : response.result;
    }
  }
});
mountAccountToolbar();
