use crate::game::{Game, Phase};
use std::{
    hash::{DefaultHasher, Hash, Hasher},
    time::Instant,
};

// 固定牌序；比较规则和决策耗时。指纹只用于同一工具链下核对逐步选择和结算是否一致。
#[test]
#[ignore = "CPU 基准，请使用 --release"]
fn rules_workload() {
    for kind in ["sandaha", "paohuzi"] {
        let mut fingerprint = DefaultHasher::new();
        let mut samples = Vec::new();
        for seed in 0..1000 {
            let mut game = Game::deal(
                seed as usize % 4,
                1,
                5,
                seed,
                (kind == "paohuzi").then_some(seed % 2 == 0),
            );
            while game.phase != Phase::Finished {
                let s = game.actor() as usize;
                let start = Instant::now();
                match game.phase {
                    Phase::Bidding => game.bid(s, game.choose_bid(s)).unwrap(),
                    Phase::DeclareTrump => game.declare(s, game.choose_trump(s)).unwrap(),
                    Phase::BuryBottom => game.bury(s, game.choose_bury(s)).unwrap(),
                    Phase::Playing => {
                        if let Some(p) = &game.paohuzi {
                            let choice = p.auto_choice(&game);
                            game.phz_action(s, p.step, choice).unwrap();
                            choice.hash(&mut fingerprint);
                        } else {
                            game.play(s, game.choose_play(s)).unwrap();
                        }
                    }
                    Phase::Finished => unreachable!(),
                }
                samples.push(start.elapsed().as_nanos());
                s.hash(&mut fingerprint);
                game.hands.hash(&mut fingerprint);
            }
            serde_json::to_vec(&game.settlement)
                .unwrap()
                .hash(&mut fingerprint);
        }
        samples.sort_unstable();
        let n = samples.len();
        println!(
            "kind={kind} actions={n} mean_ns={} p95_ns={} p99_ns={} results={:016x}",
            samples.iter().sum::<u128>() / n as u128,
            samples[n * 95 / 100],
            samples[n * 99 / 100],
            fingerprint.finish()
        );
    }
}
