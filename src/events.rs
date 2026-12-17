//! Event handling

use crossterm::event::{Event as CrosstermEvent, EventStream, KeyEvent, MouseEvent};
use futures::StreamExt;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio_stream::wrappers::UnboundedReceiverStream;

#[derive(Debug, Clone)]
pub enum Event {
    Key(KeyEvent),
    Mouse(MouseEvent),
    Resize(u16, u16),
    Tick,
}

pub struct EventHandler {
    rx: UnboundedReceiverStream<Event>,
}

impl EventHandler {
    pub fn new() -> Self {
        let (event_tx, event_rx) = mpsc::unbounded_channel();

        // Spawn event loop
        tokio::spawn(async move {
            let mut tick_interval = tokio::time::interval(Duration::from_millis(100));
            let mut crossterm_events = EventStream::new();

            loop {
                tokio::select! {
                    _ = tick_interval.tick() => {
                        let _ = event_tx.send(Event::Tick);
                    }
                    Some(Ok(event)) = crossterm_events.next() => {
                        match event {
                            CrosstermEvent::Key(key) => {
                                let _ = event_tx.send(Event::Key(key));
                            }
                            CrosstermEvent::Mouse(mouse) => {
                                let _ = event_tx.send(Event::Mouse(mouse));
                            }
                            CrosstermEvent::Resize(width, height) => {
                                let _ = event_tx.send(Event::Resize(width, height));
                            }
                            _ => {}
                        }
                    }
                }
            }
        });

        Self {
            rx: UnboundedReceiverStream::new(event_rx),
        }
    }

    pub async fn next(&mut self) -> Option<Event> {
        self.rx.next().await
    }
}
