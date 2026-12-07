golden

---

# Data

## Summary

- schema: zeppbridge.ai_task
- schema_version: 1
- generated_at<volatile>
- task: golden
- detail_level: detailed
- window_anchor: workouts
- include_precise_gps: false
- personal_note: note
- curve_average_seconds: 10

### Coverage

```csv
category,workout_id,start_date,end_date,days_in_range,days_with_data,sources,missing
workout,run-noon,2026-01-10,2026-01-10,1,1,device,false
workout,strength-offset,2026-01-14,2026-01-14,1,1,device,false
workout,pool-lengths,2026-01-15,2026-01-15,1,1,device,false
workout,run-trimmed,2026-01-18,2026-01-18,1,1,device,false
workout,,2026-01-10,2026-01-18,4,4,device,false
```

### Curve statistics (full resolution)

```csv
workout_id,field,samples,min,max,mean
run-noon,altitude_m,11,30,40,35
run-noon,cadence,10,170,170,170
run-noon,distance_m,11,0,1800,900
run-noon,heart_rate,10,135,155,145.6
run-noon,pace,11,5.376344086021505,5.555555555555555,5.47
run-noon,power_watts,11,220,230,225
run-noon,speed,11,3,3.1,3.05
run-noon,stride_cm,11,105,105,105
strength-offset,heart_rate,5,100,120,110
pool-lengths,heart_rate,6,115,120,117.5
run-trimmed,altitude_m,7,32,38,35
run-trimmed,cadence,6,170,170,170
run-trimmed,distance_m,7,0,1080,540
run-trimmed,pace,7,5.411255411255411,5.518763796909493,5.46
run-trimmed,power_watts,7,222,228,225
run-trimmed,speed,7,3.02,3.08,3.05
run-trimmed,stride_cm,7,105,105,105
run-trimmed,heart_rate,6,141,151,146
```

## Workouts

### Selected workouts

```csv
workout_id,workout_type,start_time,end_time,avg_hr (bpm),calories (kcal),distance_meters (m),gps_available,max_hr (bpm),moving_seconds (s),sample_count,source_scope,training_load (load),avg_cadence_spm (spm),avg_stride_cm (cm),elevation_gain_m (m),elevation_loss_m (m),max_altitude_m (m),max_cadence_spm (spm),min_altitude_m (m),min_hr (bpm)
run-noon,running,2026-01-10T12:00:00+00:00,2026-01-10T12:10:00+00:00,145,120,1800.0,true,160,570,11,device,18.5,,,,,,,,
strength-offset,strength,2026-01-14T12:30:00+00:00,2026-01-14T12:50:00+00:00,110,150,,false,135,,5,device,,,,,,,,,
pool-lengths,pool_swimming,2026-01-15T12:00:00+00:00,2026-01-15T12:05:00+00:00,120,,75.0,false,,,6,device,,,,,,,,,
run-trimmed,running,2026-01-18T12:02:00+00:00,2026-01-18T12:08:00+00:00,146,120,1080.0,true,151,330,7,device,18.5,170.0,105.0,6.0,0.0,38.0,170.0,32.0,141
```

### Workouts in range

```csv
workout_id,workout_type,start_time,end_time,avg_hr (bpm),calories (kcal),distance_meters (m),max_hr (bpm),moving_seconds (s),source_scope,training_load (load),min_hr (bpm),trimmed_by_user
run-noon,running,2026-01-10T12:00:00+00:00,2026-01-10T12:10:00+00:00,145.0,120.0,1800.0,160.0,570.0,device,18.5,,
strength-offset,strength,2026-01-14T12:30:00+00:00,2026-01-14T12:50:00+00:00,110.0,150.0,,135.0,,device,,,
pool-lengths,pool_swimming,2026-01-15T12:00:00+00:00,2026-01-15T12:05:00+00:00,120.0,,75.0,,,device,,,
run-trimmed,running,2026-01-18T12:02:00+00:00,2026-01-18T12:08:00+00:00,146.0,120.0,1080.0,151.0,330.0,device,18.5,141.0,true
```

### Workout run-noon

#### Climbs and descents

No climb or descent reached the thresholds (at least 30.0 m of elevation change at 3.0 % average grade); the altitude only rolled gently.

#### Pauses

```csv
start_time,end_time,kind
2026-01-10T12:04:45+00:00,2026-01-10T12:05:15+00:00,manual
```

#### Series summary

```csv
field,value
average_cadence,170.0
average_pace,5.465068407422956
average_power_watts,225.0
average_stride_cm,105.0
elevation_gain_m,10.0
elevation_loss_m,0.0
max_cadence,170.0
max_power_watts,230.0
```

#### Samples (averaged over 10 s, offset from start)

```csv
offset_s,altitude_m,cadence,distance_m,heart_rate,heart_rate_min,heart_rate_max,pace,power_watts,speed,stride_cm
0,30,170,0,135,135,135,5.56,220,3,105
60,31,170,180,137,137,137,5.54,221,3.01,105
120,32,170,360,,,,5.52,222,3.02,105
180,33,170,540,141,141,141,5.5,223,3.03,105
240,34,,720,143,143,143,5.48,224,3.04,105
300,35,170,900,145,145,145,5.46,225,3.05,105
360,36,170,1080,147,147,147,5.45,226,3.06,105
420,37,170,1260,149,149,149,5.43,227,3.07,105
480,38,170,1440,151,151,151,5.41,228,3.08,105
540,39,170,1620,153,153,153,5.39,229,3.09,105
600,40,170,1800,155,155,155,5.38,230,3.1,105
```

### Workout strength-offset

#### Strength training

```csv
field,value
total_sets,3
total_reps,33
total_volume_kg,740.0
```

```csv
set_index,action_code,exercise_key,exercise_name,muscle_group,secondary_muscle_groups,reps,weight_value,weight_unit,weight_kg (kg),duration_ms (ms),avg_hr (bpm),calories_kcal (kcal)
1,65,,,,,10,40.0,kg,40.0,31000,106,
2,65,,,,,8,42.5,kg,42.5,32000,107,
3,0,,,,,15,,kg,,33000,108,
```

#### Samples (averaged over 10 s, offset from start)

```csv
offset_s,heart_rate,heart_rate_min,heart_rate_max
0,100,100,100
300,105,105,105
600,110,110,110
900,115,115,115
1200,120,120,120
```

### Workout pool-lengths

#### Laps

```csv
index,start_time,end_time,avg_cadence_spm (spm),avg_hr,distance_m (m),duration_seconds (s),max_hr,pool
1,2026-01-15T12:00:00+00:00,2026-01-15T12:00:40+00:00,,119,25.0,40,,"{""rest_after_seconds"":20,""stroke"":""freestyle"",""stroke_code"":2,""stroke_count"":21,""swim_ms"":40000,""swolf"":61}"
2,2026-01-15T12:01:00+00:00,2026-01-15T12:01:40+00:00,,120,25.0,40,,"{""rest_after_seconds"":20,""stroke_count"":22,""swim_ms"":40000,""swolf"":62}"
3,2026-01-15T12:02:00+00:00,2026-01-15T12:02:40+00:00,,121,25.0,40,,"{""stroke"":""freestyle"",""stroke_code"":2,""stroke_count"":23,""swim_ms"":40000,""swolf"":63}"
```

#### Samples (averaged over 10 s, offset from start)

```csv
offset_s,heart_rate,heart_rate_min,heart_rate_max
0,115,115,115
60,116,116,116
120,117,117,117
180,118,118,118
240,119,119,119
300,120,120,120
```

### Workout run-trimmed

Trimmed by the user. Original recording: 2026-01-18T12:00:00+00:00..2026-01-18T12:10:00+00:00, 1800.0 m. Not recomputed, still for the whole recording: calories, training_load, training_effect, anaerobic_training_effect, vo2max, rpe.

#### Climbs and descents

No climb or descent reached the thresholds (at least 30.0 m of elevation change at 3.0 % average grade); the altitude only rolled gently.

#### Pauses

```csv
start_time,end_time,kind
2026-01-18T12:04:45+00:00,2026-01-18T12:05:15+00:00,manual
```

#### Series summary

```csv
field,value
average_cadence,170.0
average_pace,5.464715860271452
average_power_watts,225.0
average_stride_cm,105.0
elevation_gain_m,6.0
elevation_loss_m,0.0
max_cadence,170.0
max_power_watts,228.0
```

#### Samples (averaged over 10 s, offset from start)

```csv
offset_s,altitude_m,cadence,distance_m,pace,power_watts,speed,stride_cm,heart_rate,heart_rate_min,heart_rate_max
0,32,170,0,5.52,222,3.02,105,,,
60,33,170,180,5.5,223,3.03,105,141,141,141
120,34,,360,5.48,224,3.04,105,143,143,143
180,35,170,540,5.46,225,3.05,105,145,145,145
240,36,170,720,5.45,226,3.06,105,147,147,147
300,37,170,900,5.43,227,3.07,105,149,149,149
360,38,170,1080,5.41,228,3.08,105,151,151,151
```

