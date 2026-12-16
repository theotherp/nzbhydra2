package org.nzbhydra.logging;

import net.logstash.logback.encoder.LogstashEncoder;
import net.logstash.logback.mask.MaskingJsonGeneratorDecorator;

/**
 * JSON log encoder that hides the same sensitive data as {@link SensitiveDataRemovingPatternLayoutEncoder}.
 * <p>
 * The masker sees every string value (message, stack trace, MDC values, ...) before it is JSON escaped, so the
 * patterns match the same text they match in the plain log. It is wired in code and not via
 * {@code <jsonGeneratorDecorator>} in logback-spring.xml so that the native image needs no reflection metadata for
 * the masking classes.
 */
public class SensitiveDataRemovingLogstashEncoder extends LogstashEncoder {

    public SensitiveDataRemovingLogstashEncoder() {
        MaskingJsonGeneratorDecorator maskingDecorator = new MaskingJsonGeneratorDecorator();
        maskingDecorator.addValueMasker((context, value) -> {
            if (value instanceof CharSequence text) {
                String masked = SensitiveDataRemovingPatternLayoutEncoder.removeSensitiveData(text.toString());
                //Returning null means "leave the value unchanged"
                return masked.contentEquals(text) ? null : masked;
            }
            return null;
        });
        maskingDecorator.start();
        addDecorator(maskingDecorator);
    }

}
