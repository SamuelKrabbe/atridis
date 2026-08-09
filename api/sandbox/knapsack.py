from ortools.sat.python import cp_model


def knapsack():
    PESOS = [4, 2, 8, 3, 7, 5, 9, 6]
    VALORES = [19, 17, 30, 13, 25, 29, 23, 10]
    MOCHILA_CAPACIDADE = 7
    MAX_ITENS = 2
    n = len(PESOS)

    solver = cp_model.CpSolver()
    model = cp_model.CpModel()

    variables = [model.new_bool_var(f"t{i + 1}") for i in range(n)]

    print("Número de variáveis =", n) 

    model.add(sum(variables[i] * PESOS[i] for i in range(n)) <= MOCHILA_CAPACIDADE)
    model.add(sum(variables[i] for i in range(n)) == MAX_ITENS)
    model.maximize(sum(variables[i] * VALORES[i] for i in range(n)))

    solver_status = solver.solve(model)
    status = solver.status_name(solver_status)

    print("Status =", status)
    if solver_status != cp_model.OPTIMAL and solver_status != cp_model.FEASIBLE:
        return 1

    solution = [f"{var}" for _, var in enumerate(variables) if solver.value(var) == 1]

    peso_final = sum(solver.value(var) * PESOS[i] for i, var in enumerate(variables))
    valor_final = solver.objective_value

    print("Solução =", solution)
    print(f"Peso final da mochila = {peso_final}Kg")
    print(f"Valor final da mochila = ${valor_final}")

    return 0

if __name__ == "__main__":
    knapsack()
