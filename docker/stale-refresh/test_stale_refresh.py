import unittest

from stale_refresh import PRIORITY, StaleRefresh, publish_packet

JOSE, DIEGO, HERNAN = "findmy_jose-muller", "findmy_juan-diego-sanchez", "findmy_hernan-sanchez"


def msg(lat, lon, acc=5.0):
    return {"latitude": lat, "longitude": lon, "gps_accuracy": acc}


class Clock:
    def __init__(self):
        self.t = 1000.0
        self.logs = []
        self.core = StaleRefresh(self.t, log=self.logs.append)
        for pid in PRIORITY:
            self.core.on_person(pid, msg(0.0, 0.0), False, self.t)

    def step(self, seconds, movers=()):
        """Advance in 5 s ticks, feeding unchanged reads; publish when told to."""
        end = self.t + seconds
        pubs = []
        while self.t < end:
            self.t += 5
            for pid in PRIORITY:
                self.core.on_person(pid, msg(0.0, 0.0), False, self.t)
            for pid in movers:
                pass
            names = self.core.decide(self.t)
            if names:
                self.core.published(self.t, names)
                pubs.append(self.t)
        return pubs


class Tests(unittest.TestCase):
    def test_no_refresh_while_fresh(self):
        c = Clock()
        self.assertEqual(c.step(170), [])

    def test_refresh_after_three_minutes_stale(self):
        c = Clock()
        pubs = c.step(200)
        self.assertEqual(len(pubs), 1)
        self.assertGreaterEqual(pubs[0] - 1000, 180)

    def test_retained_ignored_and_accuracy_change_is_fix(self):
        c = Clock()
        c.t += 170
        c.core.on_person(JOSE, msg(1.0, 1.0), True, c.t)  # retained: ignored
        c.core.on_person(DIEGO, msg(0.0, 0.0, acc=9.0), False, c.t)  # accuracy change = fix
        # Jose and Hernan stale at 180; Diego fresh
        pubs = c.step(20)
        self.assertEqual(len(pubs), 1)

    def test_rate_limit_60s(self):
        c = Clock()
        pubs = c.step(600)
        gaps = [b - a for a, b in zip(pubs, pubs[1:])]
        self.assertTrue(all(g >= 60 for g in gaps), gaps)

    def test_backoff_after_three_unanswered(self):
        c = Clock()
        pubs = c.step(1800)
        # first refreshes ~every 60 s until 3 unanswered, then about every 10 min
        early = [p for p in pubs if p <= 1000 + 180 + 200]
        late = [p for p in pubs if p > 1000 + 600]
        late_gaps = [b - a for a, b in zip(late, late[1:])]
        self.assertGreaterEqual(len(early), 3)
        self.assertTrue(all(g >= 590 for g in late_gaps), (pubs, late_gaps))
        self.assertTrue(all(p.unanswered >= 3 for p in c.core.people.values()))

    def test_backoff_clears_on_new_fix(self):
        c = Clock()
        c.step(1800)
        c.t += 5
        c.core.on_person(HERNAN, msg(0.01, 0.0), False, c.t)
        self.assertEqual(c.core.people[HERNAN].unanswered, 0)
        pubs = c.step(200)
        self.assertGreaterEqual(len(pubs), 1)
        self.assertLess(pubs[0] - c.t + 200, 200)

    def test_kill_switch(self):
        c = Clock()
        c.core.enabled = False
        self.assertEqual(c.step(900), [])
        self.assertTrue(any("kill switch" in l for l in c.logs))

    def test_publish_packet_not_retained(self):
        pkt = publish_packet("findmysyncplus/refresh_sync", b"refresh")
        self.assertEqual(pkt[0] & 0x01, 0)
        self.assertEqual(pkt[0] >> 4, 3)


if __name__ == "__main__":
    unittest.main()
