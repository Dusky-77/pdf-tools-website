# Month/Date/Year (Xth commit)

- 12/6/2026 (6th commit)

  - Added a lot more logic to fetching ER's
  - Fixed a lot of sources bugs which were causing ER fetch isssues
  - Also added a new subject: PST (2059, 0448)
  - Fixed the "all_papers" issue when choosing to export to a single folder
    - Will now export to a single folder with the name format: "subject_code subject_name"
  - Expanded the whole `common/` folder into multiple folders for optimisation and ease of access
  - Made the fetcher merge inserts if inserts are found
  - Can run parallel now, multiple subjects at once
  - Also added a config constant to declare what year and variant to skip completely (this is useful where the latest session hasn't been completed like right now 2026 o/n isn't completed, so why waste time trying to fetch it?)
- 12/30/2026 (7th commit)

  - Added fixes for 0448 and olevels pak studies fetching
  - Added better fetching and faster fetching
  - Added a capture all logs and generate a .txt file feature
  - Fixed a dynamic papers related issue
  - Fixed pastpapersco naming style for 0448 and 2059
  - When running mulitple subjects, they now start with the subject code in logs
  - Added a guide on top of this file on how to read the commits times
