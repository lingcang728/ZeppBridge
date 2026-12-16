pub mod strength;
pub mod strength_catalog;
pub mod swim_summary;
pub mod workout_cloud_summary;
pub mod workout_detail;

pub use workout_detail::{
    decode_workout_detail, splits_from_cumulative_distance, DecodedWorkout, LapKind, LapStats,
    PauseInterval, PoolLength, RoutePoint, WorkoutLap, WorkoutSample,
};
