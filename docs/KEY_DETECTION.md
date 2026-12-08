# Hiểu cách Transpo phát hiện key

Tài liệu này giải thích Transpo đang làm gì, kết quả nào đáng tin và kết quả nào chỉ là ước lượng.

## Tóm tắt ngắn

Transpo nghe một đoạn audio YouTube, chia âm thành 12 nốt nhạc, rồi so phần phân bố nốt đó với mẫu Major và Minor đã biết.

```text
Audio YouTube
  -> đếm ngược 45 giây
  -> dừng khi người dùng nhấn Stop analysis
  -> hủy khi chuyển YouTube video
  -> trả kết quả sau khi 45 giây hoàn tất
  -> tìm năng lượng 12 pitch class
  -> tính 24 candidate: 12 Major + 12 Minor
  -> so candidate qua nhiều cửa sổ thời gian
  -> trả key chính + mức tin cậy
```

Một điểm quan trọng:

- Key được tính từ audio gốc.
- Pitch shifter không tham gia vào feature dùng detect key.
- Transpose chỉ thay đổi kết quả “sang key mới”, không thay key gốc đã detect.

## Transpo đang đo cái gì?

Với mỗi lần phân tích, audio được chia thành 12 nhóm:

```text
C, C#, D, D#, E, F, F#, G, G#, A, A#, B
```

Chương trình ước lượng nhóm nốt nào xuất hiện mạnh trong đoạn nhạc.

Ví dụ chroma đơn giản:

```text
C  mạnh
D  ít
E  mạnh
G  mạnh
A  ít
```

Chroma không tự động nói bài đó thuộc key nào. Nó chỉ cho biết phân bố pitch class.

## Cách âm thanh được phân tích

### 1. FFT

Transpo dùng `AnalyserNode` với `fftSize = 8192` và lấy dữ liệu mỗi giây.

Frequency được giới hạn khoảng:

```text
55 Hz -> 5000 Hz
```

Đây là vùng đủ để bắt bass, melody và phần hòa âm quan trọng của nhạc phổ thông.

Tần số được đổi sang pitch bằng công thức MIDI:

$$
\text{MIDI} = 69 + 12\log_2\left(\frac{f}{440}\right)
$$

Sau đó phần dư 12 của MIDI xác định pitch class.

### 2. Chroma frame

Mỗi frame:

- loại energy quá thấp
- chuẩn hóa theo nốt mạnh nhất
- làm mềm bằng tuning weight
- giảm ảnh hưởng của bass-frequency bias
- nén năng lượng không tuyến tính

Frame hiện tại không lấy một instant duy nhất. Nó được giữ cùng các frame kế cận để tạo cửa sổ ổn định.

### 3. Cửa sổ thời gian

Phân tích mặc định chạy theo ba mốc:

```text
1 chroma frame mỗi 1 giây
4 frame tạo một cửa sổ 4 giây
cửa sổ chồng lấp qua thời gian
```

Sau cửa sổ 4 giây, ứng dụng thu thập candidate liên tục trong 45 giây. Popup chỉ hiển thị countdown và progress; key chưa được công bố trong quá trình nghe.

- Stop analysis: dừng timer và xóa dữ liệu đang thu thập
- Analyze lại: bắt đầu chu kỳ 45 giây mới
- Chuyển YouTube video: tự hủy analysis cũ và yêu cầu nhấn Analyze lại
- Sau 45 giây: công bố kết quả nếu evidence đạt ngưỡng

Không tự động theo dõi modulation sau 45 giây; người dùng có thể phân tích lại bất kỳ lúc nào.

Tối đa 16 cửa sổ gần nhất được dùng để đánh giá:

- chroma có thay đổi mạnh không
- nhiều đoạn cùng gợi ý một key không
- kết quả có stable qua thời gian không

Nghe lâu hơn giúp bỏ qua intro, một hợp âm đơn hoặc đoạn modulation ngắn.

## Bass và chord evidence

Ngoài chroma tổng, Transpo giữ một bass chroma riêng trong vùng 55–250 Hz.

Dữ liệu bass được dùng để:

- ưu tiên candidate có tonic trùng bass thường xuyên
- giảm trường hợp melody A mạnh nhưng bass D ổn định
- phân biệt một số progression Canon-like

Đồng thời mỗi candidate được so với Major/Minor triad template:

```text
Major: root, major third, perfect fifth
Minor: root, minor third, perfect fifth
```

Chord evidence lúc này vẫn là triad profile đơn giản, chưa phải chord transcription. Nó không thay đổi key dựa trên một hợp âm duy nhất.

Ví dụ:

- D bass mạnh lặp lại
- D-F#-A xuất hiện như triad
- candidate D Major nhận tonic evidence cao hơn

Điều này giúp giảm trường hợp D progression bị hiểu thành A khi âm bận rộn ở vùng giữa cao.

## Cách so key

Transpo thử 24 khả năng:

- C Major đến B Major
- C Minor đến B Minor

Mỗi candidate so với Krumhansl-Kessler Major/Minor profile bằng Pearson correlation:

$$
r(k) = \frac{\sum_i(C_i-\bar C)(P_i-\bar P)}
{\sqrt{\sum_i(C_i-\bar C)^2}\sqrt{\sum_i(P_i-\bar P)^2}}
$$

Pearson correlation xem hai hình phân bố cùng hoặc ngược hướng thế nào sau khi loại trung bình. Nó phù hợp hơn dot product đơn thuần vì không phụ thuộc hoàn toàn vào độ lớn chroma.

Candidate cuối kết hợp:

```text
55% profile correlation
12% scale compatibility
27% bass-root evidence
6% triad evidence
```

Tỷ lệ này là heuristic, chưa được calibrate bằng dataset lớn. Nó được sử dụng để ưu tiên tonic thực tế, không thay thế chord/root transcription.

Scale compatibility so các pitch class trong chroma với 7 nốt của Major hoặc Natural Minor.

## Scale matching có thể làm gì?

Scale matching trả lời:

> Các nốt xuất hiện có nằm trong scale candidate không?

Nó không đủ để kết luận key.

Ví dụ:

- D Major và B Minor có cùng nốt diatonic
- C Major và A Minor có cùng nốt diatonic

Cách khác biệt tonic phải có evidence bổ sung từ:

- bass root
- tonic chord
- chord progression
- cadence
- opening và ending phrase

Implementation hiện chưa có các evidence đó đầy đủ. Vì vậy relative Major/Minor có thể được hiển thị là uncertain thay vì ép một candidate.

## Relative Major/Minor

Khi candidate cao nhất và candidate nhì là cặp relative, và khoảng cách score nhỏ, hệ thống áp dụng guard:

- confidence bị giới hạn thấp
- kết quả có thể là `null`
- top candidates vẫn hiện trong `Show more`

Với giao diện chính, key duy nhất chỉ hiện khi đủ evidence. Candidate khác không làm ồn popup vì nằm trong phần mở rộng.

## Confidence nghĩa là gì?

Confidence không phải xác suất bài hát đúng key 100%.

Confidence hiện sử dụng:

- correlation của candidate tốt nhất
- khoảng cách top 1 và top 2
- stability của chroma qua cửa sổ
- stability của candidate qua cửa sổ
- độ phân bố pitch class
- số pitch class sparse

Kết quả được phân thành:

- `high`: candidate mạnh và ổn định
- `medium`: có evidence, nhưng candidate khác gần
- `low`: chưa đủ evidence hoặc quá uncertain

Dữ liệu chưa được calibrate bằng ground-truth dataset, nên không hiển thị confidence dưới dạng xác suất thống kê.

## Khi nào kết quả bị từ chối?

Transpo không nên trả key cho âm thanh có ít thông tin.

Code hiện từ chối kết quả khi:

- chỉ có 1–2 pitch class active
- confidence dưới ngưỡng low
- top 2 candidate quá gần nhau
- cặp relative Major/Minor chưa có tonic evidence
- chroma ổn định quá thấp

Với sparse audio, UI hiển thị `--`. Với audio phức tạp nhưng chưa chắc, UI vẫn hiển thị candidate cao nhất và gắn nhãn `low` với confidence thấp, thay vì để trống hoàn toàn.

## Tại sao nốt A4 có thể ra key sai?

A4 chỉ cung cấp thông tin pitch class A.

Nó không chứa:

- chord progression
- tonic chord
- scale context
- cadence
- bass root
- major/minor harmonic evidence

Vì vậy A4 không đủ để phân biệt 24 candidate. Implementation hiện cố ý xem A4 đơn là insufficient evidence, không coi nó là key A.

## Tại sao Canon in D có thể ra key khác?

Một đoạn video chỉ phản ánh 20 giây tại một thời điểm. Trong đoạn đó có thể xuất hiện:

- progression F#m–Bm–G–D–A
- rearrangement hoặc cover
- modulation
- passing chords
- bass line mạnh
- solo, vocal hoặc intro

Nên key của một đoạn ngắn có thể là:

- D Major
- B Minor
- hoặc một candidate khác gần

Để cải thiện Canon in D, cần phân tích:

- toàn bộ bài thay vì chỉ một đoạn
- bass root
- chord progression
- cadence và ending phrase
- sự ổn định của tonic qua thời gian

## Luồng thực tế trong Transpo

```text
MediaStreamSource
  -> AnalyserNode
  -> 12 chroma frames
  -> 4-second overlapping windows
  -> 24 candidate scoring
  -> temporal and uncertainty guard
  -> popup

MediaStreamSource
  -> SoundTouch worklet
  -> loudspeaker
```

Key detector đọc trước pitch shifter, nên transpose không làm thay đổi key gốc phân tích.

## Giao diện kết quả

Trong 45 giây, UI hiển thị countdown và progress. Kết quả chính không xuất hiện để tránh trả suy đoán khi evidence chưa đủ.


Popup mặc định chỉ hiển thị:

- candidate chính
- mode Major/Minor nếu đủ evidence
- confidence level và score
- `From`/`To` key sau transpose

Nút `Show more` chỉ hiện thêm:

- tối đa 5 candidate khác
- profile score tương đối
- scale context để người dùng hiểu at least ranking

Popup không hiển thị 24 candidate cùng lúc để tránh làm người dùng tưởng chúng có cùng độ tin cậy.

## Các hạn chế còn lại

Hiện chưa có:

- chord-root transcription theo thời gian
- beat-synchronous chord segmentation
- tonic cadence detection
- noise/percussion separation chuyên sâu
- CQT hoặc spectral whitening hoàn chỉnh
- harmonic product suppression mạnh
- calibration bằng dataset thật
- real-song benchmark

Vì vậy kết quả vẫn là ước lượng, không phải ground truth.

## Hướng cải thiện tiếp theo

Thứ tự ưu tiên:

1. Thu synthetic/note/chord/scale benchmark và labeled real songs.
2. Thêm bass chroma để estimate tonic.
3. Thêm simple chord-template matching.
4. Dùng CQT hoặc autocorrelation thay FFT thô.
5. Loại kick/drum transient.
6. Thu labeled real songs và calibrate confidence.
7. Theo dõi key theo cửa sổ dài thay vì chỉ một kết quả cuối.

## Kết luận

Implementation hiện không đo key bằng một nốt duy nhất. Nó dùng:

- 12 pitch classes
- 24 Major/Minor profiles
- 45 giây rolling temporal evidence
- bass 55–250 Hz
- triad/chord-template evidence
- Pearson correlation
- scale matching
- uncertainty guards

Độ chính xác có thể tốt hơn ở bài có chords ổn định, nhưng vẫn cần real-audio validation trước khi coi key là chắc chắn.
