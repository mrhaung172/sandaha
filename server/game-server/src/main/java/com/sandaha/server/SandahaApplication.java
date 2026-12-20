package com.sandaha.server;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class SandahaApplication {
    public static void main(String[] args) {
        SpringApplication.run(SandahaApplication.class, args);
    }
}
