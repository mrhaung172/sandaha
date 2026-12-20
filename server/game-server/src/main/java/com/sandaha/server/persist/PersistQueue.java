package com.sandaha.server.persist;

import com.sandaha.common.RuleException;
import com.sandaha.server.config.AppProperties;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;

@Component
public class PersistQueue {
    private final BlockingQueue<PersistOp> queue;
    private final int queueMax;

    public PersistQueue(AppProperties props) {
        this.queueMax = props.getPersist().getQueueMax();
        this.queue = new ArrayBlockingQueue<>(queueMax);
    }

    public int size() { return queue.size(); }
    public int maxSize() { return queueMax; }

    /** 普通事件异步入队，不阻塞；队满时短暂等待后丢弃并告警。 */
    public void addEvent(EventData e) {
        PersistOp op = new PersistOp(e, null, null, false);
        if (!queue.offer(op)) {
            try {
                if (!queue.offer(op, 100, TimeUnit.MILLISECONDS)) {
                    System.err.println("[persist] queue full, drop event " + e.gameId + "#" + e.eventSeq + " " + e.eventType);
                }
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
        }
    }

    public PersistOp addCritical(EventData e, SnapshotData s) {
        PersistOp op = new PersistOp(e, s, null, true);
        enqueueOrThrow(op);
        return op;
    }

    public PersistOp addSettle(EventData e, SnapshotData s, SettleData settle) {
        PersistOp op = new PersistOp(e, s, settle, true);
        enqueueOrThrow(op);
        return op;
    }

    private void enqueueOrThrow(PersistOp op) {
        if (!queue.offer(op)) {
            try {
                if (!queue.offer(op, 150, TimeUnit.MILLISECONDS)) {
                    throw new RuleException(50002, "持久化队列繁忙，请稍后重试");
                }
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                throw new RuleException(50002, "持久化队列繁忙，请稍后重试");
            }
        }
    }

    public void await(PersistOp op, long timeoutMs) {
        if (op == null || op.future == null) return;
        try {
            op.future.get(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            System.err.println("[persist] await failed: " + e.getMessage());
        }
    }

    public PersistOp poll(long timeoutMs) throws InterruptedException {
        return queue.poll(timeoutMs, TimeUnit.MILLISECONDS);
    }

    public void drainTo(List<PersistOp> out, int max) {
        queue.drainTo(out, max);
    }
}
