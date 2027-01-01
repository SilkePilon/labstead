# Calibre-Web

The number of books, authors and series, and if conversions, uploads and mails run or fail. It works with Calibre-Web and with Calibre-Web Automated, where it also shows the import of new books. It never shows titles.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8083` |
| User name, password | An own account for this site, without permissions |

An account that is an administrator sees the tasks of everyone and the import of Calibre-Web Automated. Another one only sees its own tasks. Accounts that only sign in through another service, such as OAuth, do not work.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Jobs: conversions and uploads, and the import of books | 1 minute | 2 |
| Statistics: books, authors, series | 1 hour | 1 |

Calibre-Web has no keys and allows 40 sign-ins per day for one account. This plugin signs in once a day and after a restart of the site. Finished tasks are in the list until Calibre-Web clears it.

## Tested with

In containers without internet, on 2027-01-01, with a wrong password too:

- Calibre-Web 0.6.28 with four books and an upload.
- Calibre-Web Automated 5.0.0 with a book that was imported from its folder.

Failed conversions and a broken import are tested with made-up answers. Calibre-Web Automated before 5.0 has the pages of Calibre-Web and should work the same way, without the import. That is not tested.

Sources: [tasks](https://github.com/janeczku/calibre-web/blob/master/cps/tasks_status.py), [numbers](https://github.com/janeczku/calibre-web/blob/master/cps/opds.py), [Calibre-Web Automated](https://github.com/crocodilestick/Calibre-Web-Automated).
