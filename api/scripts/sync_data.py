from scripts.sync.drive import GoogleDriveClient

def main():
    drive = GoogleDriveClient()

    folders = drive.list_folders()

    tests = next(
        folder
        for folder in folders
        if folder.name == "tests"
    )

    for spreadsheet in drive.list_spreadsheets(tests):
        print(spreadsheet.name)

if __name__ == "__main__":
    main()
