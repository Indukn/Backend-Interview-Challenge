import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { Task, SyncQueueItem, SyncResult, BatchSyncRequest, BatchSyncResponse } from '../types';
import { Database } from '../db/database';
import { TaskService } from './taskService';

export class SyncService {
  private apiUrl: string;
  private batchSize: number;
  private maxRetries: number;
  
  constructor(
    private db: Database,
    private taskService: TaskService,
    apiUrl: string = process.env.API_BASE_URL || 'http://localhost:3000/api'
  ) {
    this.apiUrl = apiUrl;
    this.batchSize = parseInt(process.env.SYNC_BATCH_SIZE || '50');
    this.maxRetries = parseInt(process.env.SYNC_RETRY_ATTEMPTS || '3');
  }

  async sync(): Promise<SyncResult> {
    const result: SyncResult = {
      success: false,
      synced_items: 0,
      failed_items: 0,
      errors: []
    };

    try {
      // Check connectivity first
      const isOnline = await this.checkConnectivity();
      if (!isOnline) {
        result.errors.push({
          task_id: '',
          operation: 'connectivity',
          error: 'Server is not reachable',
          timestamp: new Date()
        });
        return result;
      }

      // Get all items from sync queue, ordered chronologically per task
      const queueItems = await this.getSyncQueueItems();
      
      if (queueItems.length === 0) {
        result.success = true;
        return result;
      }

      // Process items in batches
      const batches = this.createBatches(queueItems);
      
      for (const batch of batches) {
        try {
          const batchResponse = await this.processBatch(batch);
          
          // Process each item in the batch response
          for (const item of batchResponse.processed_items) {
            if (item.status === 'success') {
              await this.updateSyncStatus(item.client_id, 'synced', item.resolved_data);
              await this.removeFromSyncQueue(item.client_id);
              result.synced_items++;
            } else if (item.status === 'conflict') {
              // Conflict was resolved, update with server data
              await this.updateSyncStatus(item.client_id, 'synced', item.resolved_data);
              await this.removeFromSyncQueue(item.client_id);
              result.synced_items++;
              
              result.errors.push({
                task_id: item.client_id,
                operation: 'conflict',
                error: `Conflict resolved using last-write-wins: ${item.error || 'No details'}`,
                timestamp: new Date()
              });
            } else {
              // Handle error
              const queueItem = batch.find(b => b.task_id === item.client_id);
              if (queueItem) {
                await this.handleSyncError(queueItem, new Error(item.error || 'Unknown error'));
              }
              result.failed_items++;
              
              result.errors.push({
                task_id: item.client_id,
                operation: queueItem?.operation || 'unknown',
                error: item.error || 'Unknown error',
                timestamp: new Date()
              });
            }
          }
        } catch (error) {
          // Handle batch-level errors
          for (const item of batch) {
            await this.handleSyncError(item, error as Error);
            result.failed_items++;
            
            result.errors.push({
              task_id: item.task_id,
              operation: item.operation,
              error: (error as Error).message,
              timestamp: new Date()
            });
          }
        }
      }

      result.success = result.failed_items === 0;
      return result;
    } catch (error) {
      result.errors.push({
        task_id: '',
        operation: 'sync',
        error: (error as Error).message,
        timestamp: new Date()
      });
      return result;
    }
  }

  async addToSyncQueue(taskId: string, operation: 'create' | 'update' | 'delete', data: Partial<Task>): Promise<void> {
    const queueItem = {
      id: uuidv4(),
      task_id: taskId,
      operation,
      data: JSON.stringify(data),
      created_at: new Date().toISOString(),
      retry_count: 0,
      error_message: null
    };

    await this.db.run(
      `INSERT INTO sync_queue (id, task_id, operation, data, created_at, retry_count, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        queueItem.id,
        queueItem.task_id,
        queueItem.operation,
        queueItem.data,
        queueItem.created_at,
        queueItem.retry_count,
        queueItem.error_message
      ]
    );
  }

  private async getSyncQueueItems(): Promise<SyncQueueItem[]> {
    const rows = await this.db.all(
      `SELECT * FROM sync_queue 
       ORDER BY task_id, created_at ASC`
    );

    return rows.map(row => ({
      id: row.id,
      task_id: row.task_id,
      operation: row.operation,
      data: JSON.parse(row.data),
      created_at: new Date(row.created_at),
      retry_count: row.retry_count,
      error_message: row.error_message
    }));
  }

  private createBatches(items: SyncQueueItem[]): SyncQueueItem[][] {
    const batches: SyncQueueItem[][] = [];
    
    for (let i = 0; i < items.length; i += this.batchSize) {
      batches.push(items.slice(i, i + this.batchSize));
    }
    
    return batches;
  }

  private async removeFromSyncQueue(taskId: string): Promise<void> {
    await this.db.run(
      'DELETE FROM sync_queue WHERE task_id = ?',
      [taskId]
    );
  }

  private async processBatch(items: SyncQueueItem[]): Promise<BatchSyncResponse> {
    const batchRequest: BatchSyncRequest = {
      items,
      client_timestamp: new Date()
    };

    const response = await axios.post(`${this.apiUrl}/batch`, batchRequest, {
      timeout: 30000,
      headers: { 'Content-Type': 'application/json' }
    });

    return response.data;
  }

  private async updateSyncStatus(taskId: string, status: 'synced' | 'error', serverData?: Partial<Task>): Promise<void> {
    const now = new Date().toISOString();
    
    let updateQuery = `UPDATE tasks SET sync_status = ?, last_synced_at = ?`;
    const params: any[] = [status, now];
    
    // If server data is provided, update with server information
    if (serverData && status === 'synced') {
      updateQuery += `, server_id = ?`;
      params.push(serverData.server_id || null);
    }
    
    updateQuery += ` WHERE id = ?`;
    params.push(taskId);
    
    await this.db.run(updateQuery, params);
  }

  private async handleSyncError(item: SyncQueueItem, error: Error): Promise<void> {
    const retryCount = item.retry_count + 1;
    
    if (retryCount >= this.maxRetries) {
      // Move to dead letter queue (mark as permanently failed)
      await this.db.run(
        `UPDATE sync_queue 
         SET retry_count = ?, error_message = ?
         WHERE id = ?`,
        [retryCount, error.message, item.id]
      );
      
      // Update task status to 'failed'
      await this.db.run(
        `UPDATE tasks SET sync_status = ? WHERE id = ?`,
        ['error', item.task_id]
      );
    } else {
      // Increment retry count and update error message
      await this.db.run(
        `UPDATE sync_queue 
         SET retry_count = ?, error_message = ?
         WHERE id = ?`,
        [retryCount, error.message, item.id]
      );
    }
  }

  async getTasksNeedingSync(): Promise<Task[]> {
    return await this.taskService.getTasksNeedingSync();
  }

  async checkConnectivity(): Promise<boolean> {
    // TODO: Check if server is reachable
    // 1. Make a simple health check request
    // 2. Return true if successful, false otherwise
    try {
      await axios.get(`${this.apiUrl}/health`, { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }
}