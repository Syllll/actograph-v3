"""Keep each snapshot for 24 hours, then one a day for 14 days and 8 weekly points.

The privacy notice announces about two months, whatever the backup schedule.
"""
import datetime
import pathlib
import sys


def obsolete(directory, now=None, suffix='.db.gz.gpg'):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    cutoff = now - datetime.timedelta(days=1)
    first_day = now.date() - datetime.timedelta(days=13)
    days, weeks = set(), set()
    for path in sorted(directory.glob(f'????????T??????Z{suffix}'), reverse=True):
        if not path.is_file() or path.is_symlink():
            continue
        try:
            timestamp = datetime.datetime.strptime(path.name[:-len(suffix)], '%Y%m%dT%H%M%SZ').replace(tzinfo=datetime.timezone.utc)
            date = timestamp.date()
        except ValueError:
            continue
        week = date.isocalendar()[:2]
        daily = date >= first_day and date not in days
        weekly = len(weeks) < 8 and week not in weeks
        if timestamp < cutoff and not daily and not weekly:
            yield path
        days.add(date)
        weeks.add(week)


if __name__ == '__main__':
    suffix = sys.argv[2] if len(sys.argv) > 2 else '.db.gz.gpg'
    if suffix not in ('.db.gz.gpg', '.pg.dump.gpg'):
        sys.exit('Unknown backup format')
    for snapshot in obsolete(pathlib.Path(sys.argv[1]), suffix=suffix):
        snapshot.unlink()
