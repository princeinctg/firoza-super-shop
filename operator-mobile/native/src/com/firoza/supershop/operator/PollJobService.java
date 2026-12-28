package com.firoza.supershop.operator;

import android.app.job.JobParameters;
import android.app.job.JobService;

// Watchdog: runs every ~15 min even when the app was swiped away or the
// phone rebooted (persisted job). Polls notifications directly and tries
// to restart the 25s AlertService. This is NOT Messenger-style FCM push;
// it is the strongest no-Firebase fallback Android allows.
public class PollJobService extends JobService {
    @Override public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try {
                try { AlertService.createChannels(this); } catch (Throwable ignored) {}
                try { AlertService.pollOnce(this); } catch (Throwable ignored) {}
                try { AlertService.start(this); } catch (Throwable ignored) {}
            } catch (Throwable ignored) {
            } finally {
                try { jobFinished(params, false); } catch (Throwable ignored) {}
            }
        }, "firoza-poll-job").start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { return true; }
}
