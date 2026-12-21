package com.sandaha.common.paohuzi;

import com.sandaha.common.GameEngine;
import com.sandaha.common.GamePhase;
import com.sandaha.common.RuleException;
import com.sandaha.common.SettlementResult;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static com.sandaha.common.paohuzi.PaohuziRules.*;

/** 一轮只让当前有优先权的玩家操作。手牌、庄位、回合与托管由房间已有的对局状态承载。 */
public class PaohuziRound {
    private static final Set<String> AUTO_ACTIONS = Set.of("摸牌", "起提", "偎", "臭偎", "提", "跑");

    public record Choice(String action, List<Integer> cards) {
        Choice(String action) { this(action, List.of()); }
    }
    public record Offer(int seat, List<Choice> choices) {}
    public record View(int step, int remaining, int points, int face, int source, boolean drawn,
                       boolean autoDraw, boolean autoAction, int lastSeat, String lastAction,
                       List<Integer> lastCards, List<List<Meld>> melds,
                       List<List<Integer>> discards, List<Choice> choices, int winner,
                       List<Meld> winning, Score score) {}

    public boolean redBlack = true;
    public List<Integer> pile = new ArrayList<>();
    public List<List<Meld>> melds = new ArrayList<>();
    public List<List<Integer>> discards = new ArrayList<>();
    public List<Set<Integer>> passed = new ArrayList<>();
    public List<Offer> pending = new ArrayList<>();
    // 下家可以先碰，但若选吃，须等翻牌者让吃后才落牌。
    public Choice reservedEat;
    public int face = -1;
    public int source = -1;
    public boolean drawn;
    public int lastSeat = -1;
    public String lastAction = "";
    public List<Integer> lastCards = List.of();
    public int step;
    public int winner = -1;
    public List<Meld> winning = List.of();
    public Score score;

    public void start(GameEngine g) {
        var deal = deal(g.dealerSeat, g.seed);
        g.hands = deal.hands();
        pile = deal.pile();
        for (int i = 0; i < 4; i++) {
            melds.add(new ArrayList<>());
            discards.add(new ArrayList<>());
            passed.add(new HashSet<>());
        }
        opening(g);
    }

    // 起手四张必须提，多提从牌墩补齐，庄家先出。
    private void opening(GameEngine g) {
        for (int n = 0; n < 4; n++) {
            int seat = (g.dealerSeat + n) % 4;
            var hand = g.hands.get(seat);
            for (int c : hand) {
                if (Collections.frequency(hand, c) == 4) {
                    pending.add(new Offer(seat, List.of(new Choice("起提", List.of(c)))));
                    g.turnSeat = seat;
                    return;
                }
            }
        }
        source = g.dealerSeat;
        offerDiscard(g, g.dealerSeat, true);
    }

    public boolean awaitingDraw() {
        return !pending.isEmpty() && pending.getFirst().choices.getFirst().action.equals("摸牌");
    }

    /** 摸牌、起提、偎、臭偎、提、跑均为规则必定操作，由服务端自动执行，不让玩家手动确认。 */
    public boolean awaitingAuto() {
        if (pending.isEmpty()) return false;
        var choices = pending.getFirst().choices;
        return choices.size() == 1 && AUTO_ACTIONS.contains(choices.getFirst().action);
    }

    public View view(int seat) {
        var visible = new ArrayList<List<Meld>>();
        for (int i = 0; i < 4; i++) {
            if (i == seat) visible.add(melds.get(i));
            else visible.add(melds.get(i).stream().map(m -> m.kind() == Kind.WEI
                    ? new Meld(Kind.WEI, List.of(-1, -1, -1)) : m).toList());
        }
        boolean autoDraw = awaitingDraw();
        boolean autoAction = awaitingAuto();
        var choices = !autoAction && !pending.isEmpty() && pending.getFirst().seat == seat
                ? pending.getFirst().choices : List.<Choice>of();
        // 自摸成偎时只让摸牌者看这张牌，避免其他人从翻牌快照读到暗偎。
        boolean concealed = seat != source && !pending.isEmpty()
                && pending.getFirst().choices.getFirst().action.equals("偎");
        List<Integer> visibleLastCards = lastCards == null ? List.of()
                : (seat != lastSeat && "偎".equals(lastAction) ? List.of(-1, -1, -1) : lastCards);
        return new View(step, pile.size(), points(melds.get(seat)), concealed ? -2 : face, source, drawn,
                autoDraw, autoAction, lastSeat, lastAction, visibleLastCards, visible, discards, choices, winner, winning, score);
    }

    public void act(GameEngine g, int seat, int version, int index) {
        if (g.phase != GamePhase.PLAYING || seat != g.turnSeat) throw new RuleException(30001, "不在你的回合");
        var choices = pending.getFirst().choices;
        if (step != version || index < 0 || index >= choices.size()) throw new RuleException(30009, "当前操作已变化");
        Choice move = choices.get(index);
        step++;
        if (move.action.equals("吃") && drawn && seat != source && pending.size() > 1) {
            reservedEat = move;
            pending.removeFirst();
            g.turnSeat = source;
            return;
        }
        lastSeat = seat;
        lastAction = move.action;
        lastCards = List.of();
        if (move.action.equals("过")) {
            if (choices.stream().anyMatch(c -> c.action.equals("碰") || c.action.equals("吃"))) passed.get(seat).add(face);
            pending.removeFirst();
            if (!pending.isEmpty()) {
                g.turnSeat = pending.getFirst().seat;
                return;
            }
            if (reservedEat == null) {
                nextDraw(g, source);
                return;
            }
            seat = (source + 1) % 4;
            move = reservedEat;
            lastSeat = seat;
            lastAction = move.action;
        }
        reservedEat = null;
        pending.clear();
        var hand = g.hands.get(seat);
        var table = melds.get(seat);
        switch (move.action) {
            case "起提" -> {
                int c = move.cards.getFirst();
                lastCards = Collections.nCopies(4, c);
                hand.removeAll(List.of(c));
                if (!table.isEmpty()) {
                    hand.add(pile.removeFirst());
                    hand.sort(Integer::compare);
                }
                table.add(new Meld(Kind.TI, Collections.nCopies(4, c)));
                opening(g);
            }
            case "出牌" -> {
                int c = move.cards.getFirst();
                lastCards = List.of(c);
                hand.remove(Integer.valueOf(c));
                passed.get(seat).add(c);
                reveal(g, seat, c, false);
            }
            case "摸牌" -> reveal(g, seat, pile.removeFirst(), true);
            case "胡" -> {
                lastCards = face >= 0 ? List.of(face) : List.of();
                finish(g, seat);
            }
            case "吃" -> {
                lastCards = List.copyOf(move.cards);
                var used = new ArrayList<>(move.cards);
                used.remove(Integer.valueOf(face));
                for (Integer c : used) hand.remove(c);
                for (int i = 0; i < move.cards.size(); i += 3) {
                    table.add(new Meld(Kind.CHI, List.copyOf(move.cards.subList(i, i + 3))));
                }
                face = -1;
                offerDiscard(g, seat, false);
            }
            case "碰", "偎", "臭偎", "跑", "提" -> {
                Kind kind = switch (move.action) {
                    case "碰" -> Kind.PENG;
                    case "跑" -> Kind.PAO;
                    case "提" -> Kind.TI;
                    default -> Kind.WEI;
                };
                boolean quad = kind == Kind.PAO || kind == Kind.TI;
                lastCards = Collections.nCopies(quad ? 4 : 3, face);
                hand.removeAll(List.of(face));
                if (quad) table.removeIf(m -> (m.kind() == Kind.PENG || m.kind() == Kind.WEI) && m.cards().getFirst() == face);
                table.add(new Meld(kind, Collections.nCopies(quad ? 4 : 3, face)));
                face = -1;
                if (quad && table.stream().filter(m -> m.cards().size() == 4).count() > 1) {
                    if (canHu(g, seat)) {
                        pending.add(new Offer(seat, List.of(new Choice("胡"), new Choice("过"))));
                        g.turnSeat = seat;
                    } else nextDraw(g, seat);
                } else offerDiscard(g, seat, kind != Kind.PENG);
            }
        }
    }

    private boolean canHu(GameEngine g, int seat) {
        return !winningGroups(g.hands.get(seat), melds.get(seat), face, drawn && seat == source).isEmpty();
    }

    private void offerDiscard(GameEngine g, int seat, boolean checkHu) {
        List<Choice> choices = new ArrayList<>();
        if (checkHu && canHu(g, seat)) choices.add(new Choice("胡"));
        var hand = g.hands.get(seat);
        hand.stream().distinct().filter(c -> Collections.frequency(hand, c) < 3)
                .forEach(c -> choices.add(new Choice("出牌", List.of(c))));
        if (choices.isEmpty()) {
            nextDraw(g, seat);
            return;
        }
        pending.add(new Offer(seat, choices));
        g.turnSeat = seat;
    }

    /** 偎、提优先。接着依次问胡、跑碰、吃。手打的牌只给下家吃，翻牌先问本人。 */
    private void reveal(GameEngine g, int seat, int card, boolean draw) {
        face = card;
        source = seat;
        drawn = draw;
        if (draw) {
            int own = Collections.frequency(g.hands.get(seat), card);
            boolean wei = hasMeld(seat, Kind.WEI);
            if (own >= 2 || wei) {
                String action = own == 3 || wei ? "提" : passed.get(seat).contains(card) ? "臭偎" : "偎";
                pending.add(new Offer(seat, List.of(new Choice(action))));
                g.turnSeat = seat;
                return;
            }
        }
        for (int i = draw ? 0 : 1; i < 4; i++) {
            int other = (seat + i) % 4;
            if (canHu(g, other)) pending.add(new Offer(other, List.of(new Choice("胡"), new Choice("过"))));
        }
        // 胡牌询问始终在前。同一家吃碰共用一次选择，碰的优先权排在单独吃牌之前。
        int afterHu = pending.size();
        for (int i = draw ? 0 : 1; i < 4; i++) {
            int other = (seat + i) % 4;
            var hand = g.hands.get(other);
            int count = Collections.frequency(hand, face);
            if (count == 3 || hasMeld(other, Kind.WEI) || (draw && hasMeld(other, Kind.PENG))) {
                pending.add(afterHu, new Offer(other, List.of(new Choice("跑"))));
                break;
            }
            if (passed.get(other).contains(face) || (i > 1 && count != 2)) continue;
            var loose = hand.stream().filter(c -> Collections.frequency(hand, c) < 3).toList();
            var choices = new ArrayList<Choice>();
            boolean canPeng = count == 2 && loose.size() > 2;
            if (canPeng) choices.add(new Choice("碰"));
            if (i <= 1) {
                var withCard = new ArrayList<>(loose);
                withCard.add(face);
                eatWays(withCard, face, new ArrayList<>(), choices);
            }
            if (choices.isEmpty()) continue;
            choices.add(new Choice("过"));
            pending.add(canPeng ? afterHu : pending.size(), new Offer(other, choices));
        }
        if (pending.isEmpty()) nextDraw(g, seat);
        else g.turnSeat = pending.getFirst().seat;
    }

    private boolean hasMeld(int seat, Kind kind) {
        return melds.get(seat).stream().anyMatch(m -> m.kind() == kind && m.cards().getFirst() == face);
    }

    /** 手中还有相同字必须一并比出，且吃完至少留一张能打的散牌。 */
    static void eatWays(List<Integer> loose, int face, List<Integer> used, List<Choice> result) {
        if (!loose.contains(face)) {
            if (!loose.isEmpty()) result.add(new Choice("吃", List.copyOf(used)));
            return;
        }
        // 按固定顺序取门子，避免“吃甲比乙”和“吃乙比甲”重复。允许两组相同的牌。
        var patterns = phrases(face);
        int start = used.isEmpty() ? 0 : patterns.indexOf(used.subList(used.size() - 3, used.size()));
        for (int i = start; i < patterns.size(); i++) {
            var phrase = patterns.get(i);
            var rest = subtract(loose, phrase);
            if (rest == null) continue;
            used.addAll(phrase);
            eatWays(rest, face, used, result);
            used.subList(used.size() - 3, used.size()).clear();
        }
    }

    private void nextDraw(GameEngine g, int after) {
        if (face >= 0) discards.get(source).add(face);
        else source = -1; // 跑、提后直接轮转，没有新弃牌
        face = -1;
        if (pile.isEmpty()) {
            finish(g, -1);
            return;
        }
        g.turnSeat = (after + 1) % 4;
        pending.add(new Offer(g.turnSeat, List.of(new Choice("摸牌"))));
    }

    private void finish(GameEngine g, int seat) {
        winner = seat;
        SettlementResult r = new SettlementResult();
        r.baseStake = g.baseStake;
        r.dealerSeat = g.dealerSeat;
        r.nextFirstBidSeat = seat < 0 ? (g.dealerSeat + 1) % 4 : seat;
        r.dealerStayed = seat == g.dealerSeat;
        r.xianWin = seat >= 0 && seat != g.dealerSeat;
        r.grade = "PAOHUZI_DRAW";
        r.gradeLabel = "荒庄";
        if (seat >= 0) {
            boolean self = drawn && source == seat;
            winning = winningGroups(g.hands.get(seat), melds.get(seat), face, self);
            int reds = (int) winning.stream().flatMap(m -> m.cards().stream()).filter(PaohuziRules::red).count();
            int payer = !drawn && source != seat ? source : -1;
            score = score(points(winning), reds, redBlack, self, g.baseStake, seat, payer);
            r.perSeatDelta = score.delta();
            r.xianScore = score.huxi();
            r.grade = "PAOHUZI_WIN";
            r.gradeLabel = (self ? "自摸 · " : "") + score.pattern();
        }
        g.settlement = r;
        g.phase = GamePhase.FINISHED;
        g.turnSeat = -1;
    }

    /** 只用自己的手牌及本回合允许的动作。先胡，保留对子、坎和相邻字。 */
    public int autoChoice(GameEngine g) {
        var choices = pending.getFirst().choices;
        if (!choices.getFirst().action.equals("出牌")) return 0;
        var hand = g.hands.get(g.turnSeat);
        return choices.indexOf(Collections.min(choices, Comparator.comparingInt(c -> {
            int f = c.cards.getFirst();
            int cost = red(f) ? 2 : 0;
            for (int other : hand) {
                if (f == other) cost += 8;
                else if (f / 10 == other / 10 && Math.abs(f - other) <= 2) cost += 2;
            }
            return cost;
        })));
    }
}
