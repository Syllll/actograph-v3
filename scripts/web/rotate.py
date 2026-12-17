"""Keep each snapshot for 24 hours, then 14 daily and 8 weekly restore points."""
import datetime
import pathlib
import sys


def obsolete(directory, now=None):
    cutoff = (now or datetime.datetime.now(datetime.timezone.utc)) - datetime.timedelta(days=1)
    days, weeks = set(), set()
    for path in sorted(directory.glob('????????T??????Z.db.gz.gpg'), reverse=True):
        if not path.is_file() or path.is_symlink():
            continue
        try:
            timestamp = datetime.datetime.strptime(path.name, '%Y%m%dT%H%M%SZ.db.gz.gpg').replace(tzinfo=datetime.timezone.utc)
            date = timestamp.date()
        except ValueError:
            continue
        week = date.isocalendar()[:2]
        daily = len(days) < 14 and date not in days
        weekly = len(weeks) < 8 and week not in weeks
        if timestamp < cutoff and not daily and not weekly:
            yield path
        days.add(date)
        weeks.add(week)


if __name__ == '__main__':
    for snapshot in obsolete(pathlib.Path(sys.argv[1])):
        snapshot.unlink()
