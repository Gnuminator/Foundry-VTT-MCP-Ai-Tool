### Changed

- Development setup: a shell call now starts one hook process before and one after, instead of six and
  two. Shell output in this project is capped at 12,000 characters; longer output is saved to a file.
