package com.sandaha.common;

public class RuleException extends RuntimeException {
    private final int code;

    public RuleException(int code, String message) {
        super(message);
        this.code = code;
    }

    public int getCode() { return code; }
}
