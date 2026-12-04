# ML-1: evaluation harness (issue #16)
# Goal: measure how well a speech model hears French, with numbers that can be compared across runs.
# In ml0 the model was the thing I studied. Here the model is the ruler (the tool that measures the learner),
# and this notebook checks how accurate the ruler is before #18 uses it to judge learners.
# What I keep from here moves into `french-ai eval` in ai/.
#
# %% Setup
# Tasks:
# 1. add the libraries this notebook needs: uv add faster-whisper "av<19" datasets jiwer num2words psutil
#    (faster-whisper: the same engine the server uses; datasets: downloads FLEURS; jiwer: a reference WER
#    library to check my own code against; num2words: numbers to French words; psutil: memory of a process)
# 2. import them and print their versions
#
# %% task 1 and 2: imports and versions


# %% Block 1 - Datasets
# Notes:
# 1. To measure a model you need audio where the true words are already known. The true text is called the
#    reference (or ground truth); what the model writes is called the hypothesis.
# 2. Three datasets, three questions:
#    - FLEURS fr_fr (Google): native speakers reading Wikipedia sentences, clean audio.
#      Question: how good is the model on good French?
#    - Common Voice French (Mozilla): many volunteers, many microphones, many accents.
#      Question: how good is it on real, messy recordings?
#    - My own beginner recordings: me reading the app's own drill sentences.
#      Question: how good is it on the people who will actually use the app? This is the one that matters most.
# 3. A dataset here is just a list of (audio file, reference text) pairs. A folder with a metadata.csv
#    (columns: file, text) is the simplest format, and every source can be turned into it.
#
# Tasks:
# 1. load the FLEURS fr_fr test split with Hugging Face datasets (streaming=True, so it doesn't download
#    everything); take the first 50 clips; if datasets refuses the loading script, load the parquet files instead
# 2. look at one FLEURS row: print every field; compare "transcription" with "raw_transcription"; play the audio
# 3. save the 50 clips as 16 kHz wav plus a metadata.csv in data/fleurs/
# 4. get a small Common Voice French sample (find where Mozilla distributes it now; you must accept its terms);
#    take 50 clips from the test split and save them the same way in data/commonvoice/
# 5. pick 20 drill sentences from web/src/content/lessons/1.*.json; record yourself reading each once,
#    as a beginner, without practising first; save them with a metadata.csv in data/beginner/
# 6. write load_folder(path) that reads any of these folders and returns a list of (wav path, reference text)
# 7. print, for each dataset: number of clips, total minutes of audio, shortest and longest clip
# 8. write observations
#
# %% task 1: load the FLEURS fr_fr test split (streaming); take the first 50 clips


# %% task 2: look at one FLEURS row; compare transcription with raw_transcription; play the audio


# %% task 3: save the 50 clips as 16 kHz wav plus a metadata.csv in data/fleurs/


# %% task 4: get 50 Common Voice French test clips into data/commonvoice/


# %% task 5: record 20 drill sentences from lessons 1.x as a beginner into data/beginner/


# %% task 6: write load_folder(path) -> list of (wav path, reference text)


# %% task 7: per dataset: number of clips, total minutes, shortest and longest clip


# %% Block 1 - Observations
# Q1. FLEURS has both "transcription" and "raw_transcription". What is the difference, and which one should be
#     the reference when we normalize ourselves?
# My answer:
#
# Q2. Why is 50 clips enough to start, and what would go wrong with only 5?
# My answer:
#
# Q3. Your beginner sentences are short drill phrases; FLEURS sentences are long. How could sentence length
#     change the error rate, even with the same model?
# My answer:
#
# Q4. Why record without practising first?
# My answer:
#

# %% Block 2 - Normalizer
# Notes:
# 1. Before comparing reference and hypothesis, both are normalized, so that differences which aren't mistakes
#    stop counting: "Bonjour, Madame." and "bonjour madame" are the same answer.
# 2. The server's scoring.py already does part of this in tokens(): lower case, punctuation removed, straight
#    apostrophes, hyphens split, accents ignored. #16 makes one shared normalizer and adds numbers.
# 3. Every rule is a choice. Ignoring accents forgives "ca" for "ça", but it also forgives "ou" for "où".
#    Write down each choice and why.
#
# Tasks:
# 1. write 15 pairs that should count as equal, covering: case, punctuation, accents, ’ vs ', hyphens
#    (allez-vous), elision (l'homme, j'ai), numbers ("22" vs "vingt-deux", "1er" vs "premier"), and spaces
#    before ? and ! (French typography)
# 2. write 5 pairs that must stay different (for example "ou" / "où" if you keep accents, "a" / "à")
# 3. write normalize(text) -> list of words, starting from scoring.tokens in ai/src/french_ai/scoring.py
# 4. add numbers: digits to French words with num2words(n, lang="fr"); decide whether "vingt-deux" is one word
#    or two after hyphens are split, and make both sides agree
# 5. run all 20 pairs and print which pass
# 6. normalize the 50 FLEURS references and print any that changed in a surprising way
# 7. write observations
#
# %% task 1: 15 pairs that should be equal


# %% task 2: 5 pairs that must stay different


# %% task 3: normalize(text) -> list of words, starting from scoring.tokens


# %% task 4: numbers to French words with num2words; make "22" and "vingt-deux" agree


# %% task 5: run all 20 pairs and print which pass


# %% task 6: normalize the 50 FLEURS references; print surprising changes


# %% Block 2 - Observations
# Q1. Which accent pairs did you have to give up on, and is ignoring accents still the right call for scoring
#     learners? (Think of "a" / "à" and "ou" / "où".)
# My answer:
#
# Q2. Whisper writes some numbers as digits and some as words. What would WER look like without the number rule?
# My answer:
#
# Q3. Why must the reference and the hypothesis go through exactly the same normalizer?
# My answer:
#

# %% Block 3 - WER and CER
# Notes:
# 1. WER (word error rate) = (S + D + I) / N
#    S = substituted words, D = deleted (missed) words, I = inserted (extra) words, N = words in the reference.
#    The counts come from the same Levenshtein alignment the server uses for /v1/score.
# 2. CER (character error rate) is the same formula on letters instead of words. It is kinder to small slips:
#    "allé" for "aller" is 1 wrong word but only 1 or 2 wrong letters.
# 3. Over a dataset, add up all errors and divide by all reference words (corpus WER). Averaging each sentence's
#    WER instead gives short sentences far too much weight.
#
# Tasks:
# 1. write wer_counts(reference_words, hypothesis_words) -> (S, D, I, N) with Levenshtein; reuse the idea of
#    scoring.score_words
# 2. try it on: reference "je suis très content", hypotheses "je suis content", "je suis très très content",
#    "tu es content"; check the counts by hand
# 3. make WER go above 100% and explain how
# 4. write cer(reference, hypothesis) on the normalized text joined with spaces
# 5. check your WER and CER against jiwer on the same normalized pairs; they must match exactly
# 6. compute corpus WER and the mean of per-sentence WER on a few made-up pairs where they differ a lot
# 7. write observations
#
# %% task 1: wer_counts(reference_words, hypothesis_words) -> (S, D, I, N)


# %% task 2: the three hypotheses for "je suis très content"; check by hand


# %% task 3: make WER go above 100%


# %% task 4: cer(reference, hypothesis)


# %% task 5: check against jiwer


# %% task 6: corpus WER vs mean of per-sentence WER


# %% Block 3 - Observations
# Q1. Why can WER be above 100%, and can accuracy (1 - WER) then be trusted as a "percent right"?
# My answer:
#
# Q2. Give a case where WER is bad but CER is fine. What does that tell you about the mistake?
# My answer:
#
# Q3. /v1/score gives 100 × correct ÷ expected and ignores extra words. How is that different from 1 - WER, and
#     why is it the right choice for a learner but not for judging a model?
# My answer:
#

# %% Block 4 - Latency and memory
# Notes:
# 1. A learner waits for every drill, and many learners have old laptops, so speed and memory matter as much
#    as accuracy.
# 2. Latency: time.perf_counter() around the transcription only. The first call is slower (warm-up: caches
#    filling, code being prepared), so measure it separately and leave it out of the average.
# 3. Real-time factor (RTF) = processing seconds ÷ audio seconds. Below 1 is faster than real time.
# 4. Peak RAM: the most memory the process used at any moment. faster-whisper runs in C++ (CTranslate2), so
#    Python-only tools like tracemalloc don't see most of it; ask the operating system instead (psutil, or
#    resource.getrusage(...).ru_maxrss, which is in KB on Linux and bytes on macOS).
#
# Tasks:
# 1. print the process RAM before loading the model, after loading it, and after one transcription
# 2. time the first transcription and then 10 more of the same clip; compare the first with the rest
# 3. compute RTF for a short drill clip and a long FLEURS clip; which is worse, and why?
# 4. compare compute_type int8 and float32 for model small on CPU: latency and peak RAM
# 5. compare model tiny, base and small: latency and peak RAM (accuracy comes in block 5)
# 6. write observations
#
# %% task 1: RAM before loading, after loading, after one transcription


# %% task 2: first transcription vs the next 10


# %% task 3: RTF for a short drill clip and a long FLEURS clip


# %% task 4: int8 vs float32 for small on CPU


# %% task 5: tiny vs base vs small: latency and peak RAM


# %% Block 4 - Observations
# Q1. Why is the first transcription slower, and what does that mean for the very first drill a learner records?
# My answer:
#
# Q2. Why is RTF worse for short clips?
# My answer:
#
# Q3. Peak RAM of small int8 vs float32: which would you ship for a learner with 8 GB of RAM, and why?
# My answer:
#

# %% Block 5 - Runs
# Notes:
# 1. A run = one model + one engine + one dataset + one normalizer version. Each run gives WER, CER, latency
#    and peak RAM, plus a result for every clip.
# 2. Use the same settings as the server (language="fr", word_timestamps=True, vad_filter=True), so the numbers
#    describe what learners actually get.
#
# Tasks:
# 1. write run(model, compute_type, dataset_path, vad) -> one result per clip: file, reference, hypothesis,
#    S, D, I, N, CER counts, audio seconds, processing seconds
# 2. run small int8 on FLEURS, Common Voice and beginner; print WER, CER and mean latency for each
# 3. run tiny and base on the beginner dataset
# 4. run small on beginner with vad_filter off and compare
# 5. print the 5 worst clips of the beginner run with reference and hypothesis side by side; listen to them
# 6. count which reference words are most often missed or substituted in the beginner run
# 7. write observations
#
# %% task 1: run(model, compute_type, dataset_path, vad) -> per-clip results


# %% task 2: small int8 on FLEURS, Common Voice and beginner


# %% task 3: tiny and base on beginner


# %% task 4: small on beginner with VAD off


# %% task 5: the 5 worst beginner clips; listen


# %% task 6: most missed or substituted words in the beginner run


# %% Block 5 - Observations
# Q1. Rank the three datasets by WER. Is the gap between FLEURS and beginner what you expected?
# My answer:
#
# Q2. In the worst beginner clips, was the model wrong, or did you really say something else? How could you tell?
# My answer:
#
# Q3. Whisper autocorrects: it writes the word it expects even when the sound was off. Did you find a clip where
#     a badly said word still came out right? What does that mean for word-align-1 scoring?
# My answer:
#
# Q4. Which model would you pick for the app right now, and what is the trade-off?
# My answer:
#

# %% Block 6 - Reports
# Notes:
# 1. A number is only useful if you can compare it with the next run. A report must say exactly what produced
#    it: date, git commit of ai/, engine, model, compute type, device, dataset name and clip count, normalizer
#    version, and settings such as VAD.
# 2. Save one JSON file per run: the summary at the top, the per-clip rows below. JSON is easy to read back,
#    diff and plot.
#
# Tasks:
# 1. design the report: write one example by hand as a Python dict and decide every field name
# 2. write save_report(results, settings, path) and save every run from block 5 into reports/
# 3. write compare(report_a, report_b): a table of WER, CER, mean latency and peak RAM, and the clips whose
#    result changed the most
# 4. compare small vs tiny on beginner, and VAD on vs off
# 5. write the command line you want for `french-ai eval` (flags, defaults, where reports go)
# 6. write observations
#
# %% task 1: design the report as an example dict


# %% task 2: save_report(results, settings, path); save every block 5 run


# %% task 3: compare(report_a, report_b)


# %% task 4: small vs tiny on beginner; VAD on vs off


# %% task 5: the command line for french-ai eval


# %% Block 6 - Observations
# Q1. Which report field would you most regret leaving out six months from now, and why?
# My answer:
#
# Q2. If someone changes the normalizer, are old reports still comparable with new ones? What should the
#     report record so you can tell?
# My answer:
#
# Q3. What does #18 (teacher forcing) need from this harness that word error rate alone can't give?
# My answer:
#
