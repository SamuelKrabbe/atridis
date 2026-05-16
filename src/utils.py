import pandas as pd

def make_lookup(data: pd.Series | pd.DataFrame) -> tuple[dict, dict]:
    forward = dict(zip(data, data.index))
    reverse = dict(zip(data.index, data))
    return forward, reverse


def discipline_from_class_alias(alias: str) -> str:
    return alias.split("(")[0]

