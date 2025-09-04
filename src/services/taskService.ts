import { v4 as uuidv4 } from 'uuid';
import { Task } from '../types';
import { Database } from '../db/database';

export class TaskService {
  constructor(private db: Database) {}

  async createTask(taskData: Partial<Task>): Promise<Task> {
    const now = new Date();
    const task: Task = {
      id: uuidv4(),
      title: taskData.title || '',
      description: taskData.description,
      completed: taskData.completed || false,
      created_at: now,
      updated_at: now,
      is_deleted: false,
      sync_status: 'pending',
      server_id: taskData.server_id,
      last_synced_at: taskData.last_synced_at
    };

    // Insert into database
    await this.db.run(
      `INSERT INTO tasks (id, title, description, completed, created_at, updated_at, is_deleted, sync_status, server_id, last_synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.title,
        task.description,
        task.completed ? 1 : 0,
        task.created_at.toISOString(),
        task.updated_at.toISOString(),
        task.is_deleted ? 1 : 0,
        task.sync_status,
        task.server_id,
        task.last_synced_at?.toISOString()
      ]
    );

    // Add to sync queue
    await this.addToSyncQueue(task.id, 'create', task);

    return task;
  }

  async updateTask(id: string, updates: Partial<Task>): Promise<Task | null> {
    // Check if task exists
    const existingTask = await this.getTask(id);
    if (!existingTask) {
      return null;
    }

    const now = new Date();
    const updatedTask: Task = {
      ...existingTask,
      ...updates,
      id: existingTask.id, // Don't allow ID to be changed
      updated_at: now,
      sync_status: 'pending'
    };

    // Update in database
    await this.db.run(
      `UPDATE tasks 
       SET title = ?, description = ?, completed = ?, updated_at = ?, sync_status = ?
       WHERE id = ? AND is_deleted = 0`,
      [
        updatedTask.title,
        updatedTask.description,
        updatedTask.completed ? 1 : 0,
        updatedTask.updated_at.toISOString(),
        updatedTask.sync_status,
        id
      ]
    );

    // Add to sync queue
    await this.addToSyncQueue(id, 'update', updates);

    return updatedTask;
  }

  async deleteTask(id: string): Promise<boolean> {
    // Check if task exists
    const existingTask = await this.getTask(id);
    if (!existingTask) {
      return false;
    }

    const now = new Date();

    // Soft delete the task
    await this.db.run(
      `UPDATE tasks 
       SET is_deleted = 1, updated_at = ?, sync_status = ?
       WHERE id = ?`,
      [now.toISOString(), 'pending', id]
    );

    // Add to sync queue
    await this.addToSyncQueue(id, 'delete', { is_deleted: true });

    return true;
  }

  async getTask(id: string): Promise<Task | null> {
    const row = await this.db.get(
      'SELECT * FROM tasks WHERE id = ? AND is_deleted = 0',
      [id]
    );

    if (!row) {
      return null;
    }

    return this.rowToTask(row);
  }

  async getAllTasks(): Promise<Task[]> {
    const rows = await this.db.all(
      'SELECT * FROM tasks WHERE is_deleted = 0 ORDER BY created_at DESC'
    );

    return rows.map(row => this.rowToTask(row));
  }

  async getTasksNeedingSync(): Promise<Task[]> {
    const rows = await this.db.all(
      'SELECT * FROM tasks WHERE sync_status IN (?, ?) AND is_deleted = 0',
      ['pending', 'error']
    );

    return rows.map(row => this.rowToTask(row));
  }

  private rowToTask(row: any): Task {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      completed: Boolean(row.completed),
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
      is_deleted: Boolean(row.is_deleted),
      sync_status: row.sync_status,
      server_id: row.server_id,
      last_synced_at: row.last_synced_at ? new Date(row.last_synced_at) : undefined
    };
  }

  private async addToSyncQueue(taskId: string, operation: 'create' | 'update' | 'delete', data: Partial<Task>): Promise<void> {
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
}