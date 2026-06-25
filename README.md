# TCC

Optimization system for classes assignment using the CP-SAT solver from Google OR-Tools.

## Problem Description

The problem consists of assigning classes to professors while respecting institutional constraints, workload limits, and faculty preferences. The objective is to produce a fair and balanced distribution of teaching assignments while maximizing overall satisfaction.

## Requirements

* Docker or Podman
* Docker Compose or Podman Compose

## Project Structure

```text
.
├── api/
├── ui/
├── docker-compose.yaml
├── run
└── README.md
```

## Running the Application

The project includes a helper script that automatically detects whether Docker or Podman is installed and manages the application containers.

Start the application:

```bash
./run
```

or

```bash
./run up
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

# Convenção de Nomenclatura da API

O padrão do projeto é manter identificadores em inglês e em snake_case. 
Devido à natureza do problema modelado e por motivos de legibilidade e manutenção, 
abrem-se as seguintes exceções:

- **Logs, prints e comentários**: em pt-BR;
- **Variáveis ligadas diretamente ao problema modelado**: em pt-BR, seguindo o mais próximo possível 
a notação matemática usada na modelagem;
- **Dados de entrada originais**: em pt-BR, com nomes por extenso (sem abreviações).

