package com.sandaha.common;

import java.util.List;

public final class TrickResolver {
    private TrickResolver() {}

    /** 返回本轮最大者在 plays 中的下标。 */
    public static int winnerIndex(List<TrickPlay> plays, TrumpContext ctx) {
        if (plays.isEmpty()) throw new IllegalStateException("empty trick");
        int leadGroup = plays.get(0).pattern == null ? 0 : plays.get(0).pattern.group;
        int best = 0;
        for (int i = 1; i < plays.size(); i++) {
            if (beats(plays.get(i), plays.get(best), leadGroup)) best = i;
        }
        return best;
    }

    public static boolean beats(TrickPlay challenger, TrickPlay incumbent, int leadGroup) {
        if (challenger.kind == MoveValidator.KIND_MIXED || challenger.kind == MoveValidator.KIND_DISCARD) {
            return false;
        }
        boolean chKill = challenger.kind == MoveValidator.KIND_KILL;
        boolean incKill = incumbent.kind == MoveValidator.KIND_KILL;
        if (chKill && !incKill) return leadGroup != 0;
        if (!chKill && incKill) return false;
        if (challenger.pattern == null || incumbent.pattern == null) return false;
        return Pattern.compareStrength(challenger.pattern, incumbent.pattern) > 0;
    }
}
