import { Router, Request, Response } from 'express';
import { SyncService } from '../services/syncService';
import { TaskService } from '../services/taskService';
import { Database } from '../db/database';

export function createSyncRouter(db: Database): Router {
  const router = Router();
  const taskService = new TaskService(db);
  const syncService = new SyncService(db, taskService);

  // Trigger manual sync
  router.post('/sync', async (_req: Request, res: Response): Promise<void> => {
    try {
      // Check connectivity first
      const isOnline = await syncService.checkConnectivity();
      if (!isOnline) {
        res.status(503).json({ 
          error: 'Server is not reachable',
          success: false,
          synced_items: 0,
          failed_items: 0,
          errors: []
        });
        return;
      }

      // Call syncService.sync()
      const result = await syncService.sync();
      
      // Return sync result
      res.json(result);
    } catch (error) {
      console.error('Sync error:', error);
      res.status(500).json({ 
        error: 'Sync operation failed',
        success: false,
        synced_items: 0,
        failed_items: 0,
        errors: [{
          task_id: '',
          operation: 'sync',
          error: (error as Error).message,
          timestamp: new Date()
        }]
      });
    }
  });

  // Check sync status
  router.get('/status', async (_req: Request, res: Response) => {
    try {
      // Get pending sync count
      const pendingTasks = await taskService.getTasksNeedingSync();
      const pendingCount = pendingTasks.length;
      
      // Get last sync timestamp (from most recent successful sync)
      const lastSyncResult = await db.get(
        `SELECT last_synced_at FROM tasks 
         WHERE last_synced_at IS NOT NULL 
         ORDER BY last_synced_at DESC 
         LIMIT 1`
      );
      
      // Check connectivity
      const isOnline = await syncService.checkConnectivity();
      
      // Get sync queue size
      const queueSize = await db.get('SELECT COUNT(*) as count FROM sync_queue');
      
      res.json({
        pending_sync_count: pendingCount,
        last_sync_timestamp: lastSyncResult?.last_synced_at || null,
        is_online: isOnline,
        sync_queue_size: queueSize?.count || 0
      });
    } catch (error) {
      console.error('Error getting sync status:', error);
      res.status(500).json({ error: 'Failed to get sync status' });
    }
  });

  // Batch sync endpoint (for server-side)
  router.post('/batch', async (req: Request, res: Response) => {
    try {
      // This endpoint would typically be implemented on a separate server
      // For this challenge, we'll return a mock response
      const { items } = req.body;
      
      const processedItems = items.map((item: any) => ({
        client_id: item.task_id,
        server_id: `srv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        status: 'success',
        resolved_data: {
          ...item.data,
          server_id: `srv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          sync_status: 'synced',
          last_synced_at: new Date()
        }
      }));

      res.json({ processed_items: processedItems });
    } catch (error) {
      console.error('Batch sync error:', error);
      res.status(500).json({ error: 'Batch sync failed' });
    }
  });

  // Health check endpoint
  router.get('/health', async (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date() });
  });

  return router;
}