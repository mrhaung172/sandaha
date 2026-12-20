package com.sandaha.server.room;

import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

/** 保证每房间任务严格串行执行（不独占线程）。 */
public class SerialExecutor {
    private final ConcurrentLinkedQueue<Runnable> queue = new ConcurrentLinkedQueue<>();
    private final Executor delegate;
    private final AtomicBoolean scheduled = new AtomicBoolean(false);

    public SerialExecutor(Executor delegate) {
        this.delegate = delegate;
    }

    public void execute(Runnable task) {
        queue.add(task);
        if (scheduled.compareAndSet(false, true)) {
            delegate.execute(this::drain);
        }
    }

    private void drain() {
        try {
            Runnable r;
            while ((r = queue.poll()) != null) {
                try {
                    r.run();
                } catch (Throwable t) {
                    System.err.println("[room] task error: " + t);
                    t.printStackTrace();
                }
            }
        } finally {
            scheduled.set(false);
            if (!queue.isEmpty() && scheduled.compareAndSet(false, true)) {
                delegate.execute(this::drain);
            }
        }
    }
}
