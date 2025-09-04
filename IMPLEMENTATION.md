
### Testing the API
The server will start on `http://localhost:3000` with the following endpoints available:
- `http://localhost:3000/api/tasks` - Task CRUD operations
- `http://localhost:3000/api/sync` - Trigger manual sync
- `http://localhost:3000/api/status` - Check sync status
- `http://localhost:3000/api/health` - Health check
- `http://localhost:3000/api/batch` - Batch sync operations

### Quick API Tests
```bash
# Get all tasks
curl -X GET http://localhost:3000/api/tasks

# Create a new task
curl -X POST http://localhost:3000/api/tasks -H "Content-Type: application/json" -d '{"title":"New Task","description":"Task description"}'

# Update a task (replace {id} with actual task ID)
curl -X PUT http://localhost:3000/api/tasks/{id} -H "Content-Type: application/json" -d '{"title":"Updated Task","completed":true}'

# Delete a task (replace {id} with actual task ID)
curl -X DELETE http://localhost:3000/api/tasks/{id}

# Check sync status
curl -X GET http://localhost:3000/api/status

# Trigger manual sync
curl -X POST http://localhost:3000/api/sync

# Health check
curl -X GET http://localhost:3000/api/health
```

### PowerShell Tests (Windows)
```powershell
# Get all tasks
Invoke-RestMethod -Uri 'http://localhost:3000/api/tasks' -Method Get

# Create a task
Invoke-RestMethod -Uri 'http://localhost:3000/api/tasks' -Method Post -ContentType 'application/json' -Body '{"title":"PowerShell Task","description":"Created via PowerShell"}'

# Check sync status
Invoke-RestMethod -Uri 'http://localhost:3000/api/status' -Method Get
```
