package org.nzbhydra.indexers.exceptions;

/**
 * The indexer was not called because it recently reported that too many requests were made.
 */
public class IndexerRateLimitedException extends IndexerAccessException {

    public IndexerRateLimitedException(String message) {
        super(message);
    }

}
