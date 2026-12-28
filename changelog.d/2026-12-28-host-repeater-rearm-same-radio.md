## Update 2026-12-28 (Host repeater: re-arm only on the same radio)

Branch: `fix/host-repeater-rearm-same-radio`. No migration.

### Host repeater

- **Re-arm after a radio reconnect** only arms the radio it was armed on, with the same frequency and modulation. Before, the repeater could arm by itself, without a confirmation, on another radio that connected in the meantime. Now that cancels the re-arm; Settings and the log say why.
- Every lost connection to the radio now disarms the repeater at once, also one that is back within a second or happens during a send. Before, a short loss could go unnoticed and the repeater stayed armed. With **Re-arm after a radio reconnect** off, you arm it again yourself.
- After a lost connection nothing is sent until the radio has said which one it is. That goes for the automatic re-arm and for arming by hand.
- When the radio's answer to that question gets lost after a reconnect, RTFM-EV asks again. Before, it went on with what it knew of the radio before.
- The repeater checks the connection and the radio before every packet it sends, not once for all packets that are due.
- An advert that was not sent after all (too late, queue full, past its deadline, radio busy or refusing, repeater disarmed) no longer counts for the advert window and the advert time check of its node.
- The figures on the screen and in the MQTT `filter` topic follow the mode as soon as the repeater is armed or disarmed, not from the next packet on.
- Switching shadow mode on no longer forgets which packets were already seen, the airtime per neighbour and the newest advert time per node. A packet could be forwarded a second time after that.
- An answer that ends a hold in armed mode and in shadow mode counts once in the statistics.
- **Cancel re-arming** and **Arm live repeating...** have space between them.
