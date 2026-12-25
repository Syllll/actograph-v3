import datetime
import pathlib
import tempfile
import unittest

from rotate import obsolete


class RotationTest(unittest.TestCase):
    def test_only_discard_expired_snapshots(self):
        now = datetime.datetime(2026, 12, 14, 14, tzinfo=datetime.timezone.utc)
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            old = []
            for n in range(90):
                for hour in [11, 12]:
                    instant = (now - datetime.timedelta(days=n)).replace(hour=hour)
                    path = folder / instant.strftime('%Y%m%dT%H%M%SZ.db.gz.gpg')
                    path.touch()
                    old.append(path)
            foreign = folder / 'readme'
            foreign.touch()
            symlink = folder / '19990101T000000Z.db.gz.gpg'
            symlink.symlink_to(foreign)
            discarded = set(obsolete(folder, now))
            self.assertNotIn(foreign, discarded)
            self.assertNotIn(symlink, discarded)
            self.assertNotIn(old[0], discarded)
            self.assertNotIn(old[1], discarded)
            self.assertIn(old[2], discarded)
            self.assertNotIn(old[27], discarded)
            self.assertIn(old[29], discarded)
            # Monday 14 December is the start of the newest ISO week.
            self.assertNotIn(old[31], discarded)
            self.assertNotIn(old[87], discarded)
            self.assertIn(old[101], discarded)

    def test_weekly_backups_never_outlive_two_months(self):
        now = datetime.datetime(2027, 6, 13, 3, 20, tzinfo=datetime.timezone.utc)
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            weekly = []
            for n in range(20):
                instant = now - datetime.timedelta(weeks=n)
                path = folder / instant.strftime('%Y%m%dT%H%M%SZ.pg.dump.gpg')
                path.touch()
                weekly.append(path)
            discarded = set(obsolete(folder, now, suffix='.pg.dump.gpg'))
            self.assertEqual(discarded, set(weekly[8:]))

    def test_postgres_rotation_preserves_legacy_backups(self):
        now = datetime.datetime(2026, 12, 14, 14, tzinfo=datetime.timezone.utc)
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            for hour in [11, 12]:
                for suffix in ['.db.gz.gpg', '.pg.dump.gpg']:
                    (folder / f'20261213T{hour:02}0000Z{suffix}').touch()
            self.assertEqual(
                [path.name for path in obsolete(folder, now, suffix='.pg.dump.gpg')],
                ['20261213T110000Z.pg.dump.gpg'],
            )


if __name__ == '__main__':
    unittest.main()
