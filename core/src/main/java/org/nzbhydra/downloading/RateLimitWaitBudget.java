package org.nzbhydra.downloading;

import java.time.Duration;

/**
 * Limits how long one bulk download may wait for rate limited indexers in total, because the user's request is
 * blocked meanwhile. Must be created once per bulk download. Not thread safe.
 */
public class RateLimitWaitBudget {

    static final Duration MAX_SINGLE_WAIT = Duration.ofSeconds(10);
    static final Duration MAX_TOTAL_WAIT = Duration.ofSeconds(60);

    private Duration remaining = MAX_TOTAL_WAIT;

    /**
     * @return true if the wait is short enough, in which case it's subtracted from the budget
     */
    boolean tryUse(Duration wait) {
        if (wait.compareTo(MAX_SINGLE_WAIT) > 0 || wait.compareTo(remaining) > 0) {
            return false;
        }
        remaining = remaining.minus(wait);
        return true;
    }

}
