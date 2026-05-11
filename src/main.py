from src.utils.load_data import load_processed_data
from dataclasses import fields

def main():
    print("This is my TCC!")
    data = load_processed_data()

    for field in fields(data):
        print(f"\n{field.name}")
        print(getattr(data, field.name).head())

if __name__ == "__main__":
    main()
