import { Router, Request, Response } from 'express';
import { TaskService } from '../services/taskService';
import { Database } from '../db/database';

export function createTaskRouter(db: Database): Router {
  const router = Router();
  const taskService = new TaskService(db);

  // Get all tasks
  router.get('/', async (_req: Request, res: Response) => {
    try {
      const tasks = await taskService.getAllTasks();
      res.json(tasks);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch tasks' });
    }
  });

  // Get single task
  router.get('/:id', async (req: Request, res: Response): Promise<void> => {
    try {
      const task = await taskService.getTask(req.params.id);
      if (!task) {
        res.status(404).json({ error: 'Task not found' });
        return;
      }
      res.json(task);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch task' });
    }
  });

  // Create task
  router.post('/', async (req: Request, res: Response): Promise<void> => {
    try {
      // Validate request body
      const { title, description } = req.body;
      
      if (!title || typeof title !== 'string' || title.trim().length === 0) {
        res.status(400).json({ error: 'Title is required and must be a non-empty string' });
        return;
      }

      if (description !== undefined && typeof description !== 'string') {
        res.status(400).json({ error: 'Description must be a string' });
        return;
      }

      // Create task
      const task = await taskService.createTask({
        title: title.trim(),
        description: description?.trim()
      });

      res.status(201).json(task);
    } catch (error) {
      console.error('Error creating task:', error);
      res.status(500).json({ error: 'Failed to create task' });
    }
  });

  // Update task
  router.put('/:id', async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { title, description, completed } = req.body;

      // Validate request body
      const updates: any = {};
      
      if (title !== undefined) {
        if (typeof title !== 'string' || title.trim().length === 0) {
          res.status(400).json({ error: 'Title must be a non-empty string' });
          return;
        }
        updates.title = title.trim();
      }

      if (description !== undefined) {
        if (typeof description !== 'string') {
          res.status(400).json({ error: 'Description must be a string' });
          return;
        }
        updates.description = description.trim();
      }

      if (completed !== undefined) {
        if (typeof completed !== 'boolean') {
          res.status(400).json({ error: 'Completed must be a boolean' });
          return;
        }
        updates.completed = completed;
      }

      // Update task
      const updatedTask = await taskService.updateTask(id, updates);
      
      if (!updatedTask) {
        res.status(404).json({ error: 'Task not found' });
        return;
      }

      res.json(updatedTask);
    } catch (error) {
      console.error('Error updating task:', error);
      res.status(500).json({ error: 'Failed to update task' });
    }
  });

  // Delete task
  router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      
      const success = await taskService.deleteTask(id);
      
      if (!success) {
        res.status(404).json({ error: 'Task not found' });
        return;
      }

      res.status(204).send(); // No content response for successful delete
    } catch (error) {
      console.error('Error deleting task:', error);
      res.status(500).json({ error: 'Failed to delete task' });
    }
  });

  return router;
}