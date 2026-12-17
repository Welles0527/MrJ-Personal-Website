import { mountCalendarFavoriteCloud } from './calendar-favorites-cloud';
import { mountAccountSyncStatus } from './account-sync-status';
import { mountAccountToolbar } from './account-toolbar';
import { getCloudDb, getCloudSession } from './site-auth';
import { loadCloudTodos, setCloudTodoCompleted, watchCloudTodos } from './todo-cloud';

const boardPath = '/super-calendar/';
const path = location.pathname.toLowerCase();
if (path.endsWith(boardPath + 'daily-board.html') || path.endsWith(boardPath + encodeURIComponent('每日看板').toLowerCase() + '.html')) {
  Object.assign(window, { StockTrackingSharedAuth: { getCloudDb, getCloudSession }, MagicJDailyBoardAccount: {
    session: getCloudSession,
    layouts: () => getCloudDb().collection('officialWebsiteDailyBoardLayouts'),
    todos: {
      load: loadCloudTodos,
      watch: watchCloudTodos,
      setCompleted: setCloudTodoCompleted
    }
  } });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { mountAccountToolbar(); mountAccountSyncStatus(); mountCalendarFavoriteCloud(); }, { once: true });
else { mountAccountToolbar(); mountAccountSyncStatus(); mountCalendarFavoriteCloud(); }
