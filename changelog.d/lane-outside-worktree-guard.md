### Process

- **A lane started in the main checkout is told to stop:** when the app cannot set up a lane's worktree and starts the session in the project folder, the start hook prints a line saying so. A coding lane must not branch, edit or commit there. The planner and read-only sessions may stay.
