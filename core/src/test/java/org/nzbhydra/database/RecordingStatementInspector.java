package org.nzbhydra.database;

import org.hibernate.resource.jdbc.spi.StatementInspector;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Records the SQL which Hibernate sends to the database so that tests can check how many statements an operation
 * needs and what they look like. Register it with the property
 * {@code spring.jpa.properties.hibernate.session_factory.statement_inspector}.
 */
public class RecordingStatementInspector implements StatementInspector {

    private static final List<String> STATEMENTS = new CopyOnWriteArrayList<>();
    private static volatile boolean recording;

    @Override
    public String inspect(String sql) {
        if (recording) {
            STATEMENTS.add(sql);
        }
        return sql;
    }

    public static void start() {
        STATEMENTS.clear();
        recording = true;
    }

    /**
     * Stops recording and returns the statements recorded since {@link #start()}, lower case.
     */
    public static List<String> stop() {
        recording = false;
        List<String> statements = new ArrayList<>();
        for (String statement : STATEMENTS) {
            statements.add(statement.toLowerCase(Locale.ROOT));
        }
        STATEMENTS.clear();
        return statements;
    }
}
