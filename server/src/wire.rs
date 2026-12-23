//! 仅在网络边界改写字段名。数据库、房间事件和规则仍使用原字段。
use serde::{Serialize, Serializer};
use serde_json::Value;
use std::{collections::HashMap, sync::LazyLock};

type Keys = HashMap<&'static str, &'static str>;
static KEYS: LazyLock<(Keys, Keys)> = LazyLock::new(|| {
    let short: Keys = serde_json::from_str(include_str!("../../protocol/keys.json")).unwrap();
    let long: Keys = short.iter().map(|(&full, &key)| (key, full)).collect();
    assert_eq!(short.len(), long.len(), "重复的传输字段");
    (short, long)
});

pub fn key(name: &str) -> &str {
    KEYS.0.get(name).copied().unwrap_or(name)
}

/// 借用消息直接写入 JSON 或 MessagePack，避免复制整份手牌、战绩或快照。
pub struct Short<'a>(pub &'a Value);

impl Serialize for Short<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.0 {
            Value::Object(map) => {
                serializer.collect_map(map.iter().map(|(name, value)| (key(name), Short(value))))
            }
            Value::Array(list) => serializer.collect_seq(list.iter().map(Short)),
            scalar => scalar.serialize(serializer),
        }
    }
}

pub fn expand(value: Value) -> Value {
    match value {
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(k, v)| {
                    let name = KEYS.1.get(k.as_str()).map(|s| s.to_string()).unwrap_or(k);
                    (name, expand(v))
                })
                .collect(),
        ),
        Value::Array(list) => Value::Array(list.into_iter().map(expand).collect()),
        scalar => scalar,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::room::Room;
    use serde_json::json;

    #[test]
    fn aliases_are_unambiguous_and_do_not_change_values() {
        for (name, short) in &KEYS.0 {
            assert!(short.len() <= 2 && !KEYS.0.contains_key(short), "{name}");
        }
        let value = json!({"rooms":[{"nickname":"seat","seat":0,"online":false,"score":-300}],
            "createdAt":1_800_123_456_789_i64,"extra":{"0":null,"cards":[-1,2]}});
        let packed = serde_json::to_value(Short(&value)).unwrap();
        assert_eq!(packed[key("rooms")][0]["n"], "seat");
        assert_eq!(expand(packed), value);
    }

    #[test]
    fn lobby_payload_sizes() {
        let mut room = Room::new(&json!({})).unwrap();
        room.room_code = "312579".into();
        for name in ["湘江老王", "铁牛", "橘子洲头"] {
            room.join(room.seats.len() as i64 + 1, name).unwrap();
        }
        let value = json!({"ok":true,"ts":crate::now(),"rooms":[room.summary()]});
        let full = serde_json::to_vec(&value).unwrap();
        let short = serde_json::to_vec(&Short(&value)).unwrap();
        assert_eq!(expand(serde_json::from_slice(&short).unwrap()), value);
        println!("lobby json={} short={}", full.len(), short.len());
        assert!(short.len() < full.len());
    }
}
