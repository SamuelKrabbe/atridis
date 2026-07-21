# TCC

Optimization system for classes assignment using the CP-SAT solver from Google OR-Tools.

## Problem Description

The problem consists of assigning classes to professors while respecting institutional constraints, workload limits, and faculty preferences. The objective is to produce a fair and balanced distribution of teaching assignments while maximizing overall satisfaction.

## Requirements

None. The runner script auto-detects Docker/Podman. If only one is installed it's used automatically; if both are installed, or neither is, you're prompted to pick which one to use/install.

* **Linux** (apt, dnf, yum, zypper, pacman, or apk) and **macOS** (Homebrew): use `./run`
* **Windows**: double-click `run.cmd`, or run `.\run.ps1` from PowerShell (installs via `winget`)

## Project Structure

```text
.
├── api/
├── ui/
├── docker-compose.yaml
├── run
├── run.ps1
├── run.cmd
└── README.md
```

## Running the Application

The project includes helper scripts (`run` for Linux/macOS, `run.ps1`/`run.cmd` for Windows) that detect or install Docker/Podman and manage the application containers.

Start the application:

```bash
./run
```

or

```bash
./run up
```

On Windows:

```powershell
.\run.ps1 up
```

### Available Commands

To view all available commands:

```bash
./run help
```

## Accessing the Application

After startup, the web interface will be available at:

```text
http://localhost:8080
```

The API is exposed internally through the Nginx reverse proxy and is available to the frontend through:

```text
/api
```

