-- ============================================================================
-- Idempotent Seed Script: ĐỀ GDG Exams (Topic + Midterm + Final)
-- Verified 26/26 with SymPy against original SAMI & Đề 1 exam images.
-- Safe to re-run: preserves existing IDs/FKs and never creates duplicate rows.
-- ============================================================================

do $seed_de_gdg_exams$
declare
    v_gt1_q03 public.methus_exam_sessions;
    v_dstt_q03 public.methus_exam_sessions;
    v_exam_id uuid;
    v_cnt integer;
    v_pts_sum numeric(8,2);
    v_invalid integer;
begin
    -- ------------------------------------------------------------------------
    -- 0. Locate existing published shared Q03 topic exams (source of lecturer_id & Q03 items)
    -- ------------------------------------------------------------------------
    select * into strict v_gt1_q03
    from public.methus_exam_sessions
    where code = 'GT1-Q03-EXAM';

    select * into strict v_dstt_q03
    from public.methus_exam_sessions
    where code = 'DSTT-Q03-EXAM';

    -- ------------------------------------------------------------------------
    -- 1. Update GT1-Q03-EXAM & DSTT-Q03-EXAM -> topic template (13 pts, 1 pt/item)
    -- ------------------------------------------------------------------------
    update public.methus_exam_sessions
    set exam_template = 'topic',
        scoring_scale = 13,
        scoring = '{"multiple_choice":5,"true_false":5,"written":3}'::jsonb,
        section_config = '{"mcq":{"enabled":true,"count":5,"points_per_question":1},"true_false":{"enabled":true,"count":5,"points_per_question":1},"written":{"enabled":true,"count":3,"points_per_question":1}}'::jsonb,
        visibility = 'shared',
        class_id = null,
        status = 'published',
        published_at = coalesce(published_at, now())
    where id in (v_gt1_q03.id, v_dstt_q03.id);

    update public.methus_exam_items
    set points = 1
    where exam_id in (v_gt1_q03.id, v_dstt_q03.id);

    -- ------------------------------------------------------------------------
    -- 2. Upsert 2 Midterm shared published exams (10 MCQ + 5 T/F = 15 items, 2 pts each = 30)
    -- ------------------------------------------------------------------------
    -- >>> GT1-MIDTERM-502
    select id into v_exam_id from public.methus_exam_sessions where code = 'GT1-MIDTERM-502';
    if v_exam_id is null then
        v_exam_id := 'dbbbfdc4-55e0-5631-8823-e22365ff9baa'::uuid;
        insert into public.methus_exam_sessions (
            id, code, lecturer_id, source_exam_id, subject, topic, title,
            scoring, exam_template, scoring_scale, section_config,
            visibility, class_id, status, published_at
        ) values (
            v_exam_id, 'GT1-MIDTERM-502', v_gt1_q03.lecturer_id, v_gt1_q03.id, 'calculus_1',
            'Đề thi giữa kỳ Giải tích 1 (Mã 502)', 'Giải tích 1 · Đề thi giữa kỳ (Mã 502)',
            '{"multiple_choice":20,"true_false":10,"written":0}'::jsonb, 'midterm', 30, '{"mcq":{"enabled":true,"count":10,"points_per_question":2},"true_false":{"enabled":true,"count":5,"points_per_question":2},"written":{"enabled":false,"count":0,"points_per_question":0}}'::jsonb,
            'shared', null, 'published', now()
        );
    else
        update public.methus_exam_sessions
        set subject = 'calculus_1',
            topic = 'Đề thi giữa kỳ Giải tích 1 (Mã 502)',
            title = 'Giải tích 1 · Đề thi giữa kỳ (Mã 502)',
            source_exam_id = v_gt1_q03.id,
            scoring = '{"multiple_choice":20,"true_false":10,"written":0}'::jsonb,
            exam_template = 'midterm',
            scoring_scale = 30,
            section_config = '{"mcq":{"enabled":true,"count":10,"points_per_question":2},"true_false":{"enabled":true,"count":5,"points_per_question":2},"written":{"enabled":false,"count":0,"points_per_question":0}}'::jsonb,
            visibility = 'shared',
            class_id = null,
            status = 'published',
            published_at = coalesce(published_at, now())
        where id = v_exam_id;
    end if;

    -- Clone 5 existing MCQs from v_gt1_q03 into positions 1..5 (points = 2)
    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    )
    select
        v_exam_id, i.id, i.code,
        (row_number() over (order by i.position))::smallint,
        i.submission_type, i.title, i.problem_text, i.problem_latex, i.options, 2
    from public.methus_exam_items i
    where i.exam_id = v_gt1_q03.id and i.submission_type = 'multiple_choice'
    on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    )
    select
        v_exam_id, k.question_id, k.answer, k.reference, k.expected_answer_sympy, k.rubric_steps, k.core_viva_prompts
    from methus_private.exam_item_keys k
    join public.methus_exam_items i on i.exam_id = k.exam_id and i.id = k.question_id
    where k.exam_id = v_gt1_q03.id and i.submission_type = 'multiple_choice'
    on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- Upsert 5 verified extra MCQs into positions 6..10 (points = 2)
    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '3e716b1c-3624-59be-ae64-0b472e364a7c'::uuid, 'GT1-MID-MCQ-06', 6, 'multiple_choice',
        'Tìm hệ số của x^3 trong khai triển Maclaurin của tích hai hàm',
        'Hệ số của $x^3$ trong khai triển Maclaurin của hàm số $f(x) = e^x \ln(1 + x)$ là:',
        '[x^3]\, e^x \ln(1 + x)',
        '[{"label":"A","text":"$\\dfrac{1}{6}$"},{"label":"B","text":"$\\dfrac{1}{3}$"},{"label":"C","text":"$\\dfrac{5}{6}$"},{"label":"D","text":"$-\\dfrac{1}{6}$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '3e716b1c-3624-59be-ae64-0b472e364a7c'::uuid, 'B',
        '{"solution":"Khai triển Maclaurin đến bậc 3: $e^x = 1 + x + \\frac{x^2}{2} + \\frac{x^3}{6} + o(x^3)$ và $\\ln(1 + x) = x - \\frac{x^2}{2} + \\frac{x^3}{3} + o(x^3)$.\nNhân hai khai triển và gom tất cả các tích tạo ra bậc $x^3$: $1 \\cdot \\frac{x^3}{3} + x \\cdot \\left(-\\frac{x^2}{2}\\right) + \\frac{x^2}{2} \\cdot x = \\left(\\frac{1}{3} - \\frac{1}{2} + \\frac{1}{2}\\right)x^3 = \\frac{1}{3}x^3$.\nVậy hệ số của $x^3$ bằng $\\frac{1}{3}$. Chọn đáp án B.","topic":"Khai triển Taylor / Maclaurin","verify_type":"derivative","source_problem":"Hệ số của $x^3$ trong khai triển Maclaurin của hàm số $f(x) = e^x \\ln(1 + x)$ là:","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án B và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"GT1-MID-MCQ-06-C","prompt_text":"Tại sao không cần giữ số hạng $\\frac{x^3}{6}$ trong khai triển của $e^x$ khi tìm hệ số $x^3$ của $e^x \\ln(1+x)$?","rubric":[{"criterion_id":"c1","description":"Vì khai triển của $\\ln(1+x)$ bắt đầu từ bậc $1$ ($x$), không có hằng số tự do","max_score":0.5},{"criterion_id":"c2","description":"Do đó $\\frac{x^3}{6} \\cdot \\ln(1+x) = O(x^4)$, không đóng góp vào hệ số $x^3$","max_score":0.5}]},"incorrect":{"question_id":"GT1-MID-MCQ-06-I","prompt_text":"Nếu một bạn chỉ lấy $1 \\cdot \\frac{x^3}{3} + \\frac{x^3}{6} \\cdot 0$ hoặc quên dấu trừ trong $-\\frac{x^2}{2}$ thì sẽ chọn nhầm đáp án nào?","rubric":[{"criterion_id":"i1","description":"Quên dấu trừ ở $\\ln(1+x)$ cho $\\frac{1}{3} + \\frac{1}{2} + \\frac{1}{2} = \\frac{4}{3}$; quên nhân chéo $x^2/2 \\cdot x$ cho $\\frac{1}{3} - \\frac{1}{2} = -\\frac{1}{6}$ (đáp án D)","max_score":0.5},{"criterion_id":"i2","description":"Nhầm công thức hệ số $\\frac{f''''''(0)}{3!}$ với $f''''''(0)$ hoặc quên chia $3!$ cũng là lỗi thường gặp","max_score":0.5}]}}}'::jsonb,
        'Rational(1, 3)',
        null,
        '[{"kind":"mistake_diagnosis","question":"Nếu một bạn chỉ lấy $1 \\cdot \\frac{x^3}{3} + \\frac{x^3}{6} \\cdot 0$ hoặc quên dấu trừ trong $-\\frac{x^2}{2}$ thì sẽ chọn nhầm đáp án nào?","expected_key_points":["Quên dấu trừ ở $\\ln(1+x)$ cho $\\frac{1}{3} + \\frac{1}{2} + \\frac{1}{2} = \\frac{4}{3}$; quên nhân chéo $x^2/2 \\cdot x$ cho $\\frac{1}{3} - \\frac{1}{2} = -\\frac{1}{6}$ (đáp án D)","Nhầm công thức hệ số $\\frac{f''''''(0)}{3!}$ với $f''''''(0)$ hoặc quên chia $3!$ cũng là lỗi thường gặp"]},{"kind":"key_step_verification","question":"Tại sao không cần giữ số hạng $\\frac{x^3}{6}$ trong khai triển của $e^x$ khi tìm hệ số $x^3$ của $e^x \\ln(1+x)$?","expected_key_points":["Vì khai triển của $\\ln(1+x)$ bắt đầu từ bậc $1$ ($x$), không có hằng số tự do","Do đó $\\frac{x^3}{6} \\cdot \\ln(1+x) = O(x^4)$, không đóng góp vào hệ số $x^3$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '9ddeaf26-44be-5c95-991c-91e3dff8f6f2'::uuid, 'GT1-MID-MCQ-07', 7, 'multiple_choice',
        'Tính giới hạn dạng vô định vô cùng trừ vô cùng bằng quy tắc L''Hôpital',
        'Tính giới hạn $L = \lim_{x \to 1} \left( \dfrac{1}{\ln x} - \dfrac{1}{x - 1} \right)$.',
        '\lim_{x \to 1} \left( \frac{1}{\ln x} - \frac{1}{x - 1} \right)',
        '[{"label":"A","text":"$0$"},{"label":"B","text":"$1$"},{"label":"C","text":"$\\dfrac{1}{2}$"},{"label":"D","text":"$-\\dfrac{1}{2}$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '9ddeaf26-44be-5c95-991c-91e3dff8f6f2'::uuid, 'C',
        '{"solution":"Giới hạn có dạng vô định $\\infty - \\infty$. Quy đồng mẫu số đưa về dạng $\\frac{0}{0}$: $L = \\lim_{x \\to 1} \\frac{x - 1 - \\ln x}{(x - 1)\\ln x}$.\nÁp dụng quy tắc L''Hôpital lần 1: $L = \\lim_{x \\to 1} \\frac{1 - \\frac{1}{x}}{\\ln x + \\frac{x-1}{x}} = \\lim_{x \\to 1} \\frac{x - 1}{x\\ln x + x - 1}$ (vẫn là dạng $\\frac{0}{0}$).\nÁp dụng quy tắc L''Hôpital lần 2: $L = \\lim_{x \\to 1} \\frac{1}{\\ln x + 1 + 1} = \\frac{1}{0 + 2} = \\frac{1}{2}$. Chọn đáp án C.","topic":"Quy tắc L''Hôpital / Dạng vô định","verify_type":"limit","source_problem":"Tính giới hạn $L = \\lim_{x \\to 1} \\left( \\dfrac{1}{\\ln x} - \\dfrac{1}{x - 1} \\right)$.","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án C và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"GT1-MID-MCQ-07-C","prompt_text":"Ở lần áp dụng L''Hôpital thứ nhất, vì sao nên rút gọn nhân tử $x$ trên tử và mẫu trước khi đạo hàm lần thứ hai?","rubric":[{"criterion_id":"c1","description":"Nhân cả tử và mẫu với $x$ đưa về $\\frac{x-1}{x\\ln x + x - 1}$, tránh đạo hàm phân thức phức tạp và giảm sai sót dấu","max_score":0.5},{"criterion_id":"c2","description":"Đạo hàm mẫu mới là $(\\ln x + 1) + 1 = \\ln x + 2 \\to 2$ ngay lập tức","max_score":0.5}]},"incorrect":{"question_id":"GT1-MID-MCQ-07-I","prompt_text":"Vì sao không thể thay tương đương $\\ln x \\sim x - 1$ ngay trong tử số $x - 1 - \\ln x$ rồi kết luận $L = 0$ (đáp án A)?","rubric":[{"criterion_id":"i1","description":"Không được thay vô cùng bé tương đương trong hiệu khi hai số hạng chính triệt tiêu nhau","max_score":0.5},{"criterion_id":"i2","description":"Nếu dùng Taylor phải khai triển đến bậc 2: $\\ln(1+t) = t - \\frac{t^2}{2} + o(t^2)$ (với $t = x - 1$), từ đó tử số là $+\\frac{t^2}{2} + o(t^2)$ và mẫu số $\\sim t^2$","max_score":0.5}]}}}'::jsonb,
        'Rational(1, 2)',
        null,
        '[{"kind":"mistake_diagnosis","question":"Vì sao không thể thay tương đương $\\ln x \\sim x - 1$ ngay trong tử số $x - 1 - \\ln x$ rồi kết luận $L = 0$ (đáp án A)?","expected_key_points":["Không được thay vô cùng bé tương đương trong hiệu khi hai số hạng chính triệt tiêu nhau","Nếu dùng Taylor phải khai triển đến bậc 2: $\\ln(1+t) = t - \\frac{t^2}{2} + o(t^2)$ (với $t = x - 1$), từ đó tử số là $+\\frac{t^2}{2} + o(t^2)$ và mẫu số $\\sim t^2$"]},{"kind":"key_step_verification","question":"Ở lần áp dụng L''Hôpital thứ nhất, vì sao nên rút gọn nhân tử $x$ trên tử và mẫu trước khi đạo hàm lần thứ hai?","expected_key_points":["Nhân cả tử và mẫu với $x$ đưa về $\\frac{x-1}{x\\ln x + x - 1}$, tránh đạo hàm phân thức phức tạp và giảm sai sót dấu","Đạo hàm mẫu mới là $(\\ln x + 1) + 1 = \\ln x + 2 \\to 2$ ngay lập tức"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '8626d616-bac1-53c3-bcca-7c4c11101d9e'::uuid, 'GT1-MID-MCQ-08', 8, 'multiple_choice',
        'Tìm điều kiện tham số để tích phân suy rộng hỗn hợp hội tụ',
        'Tìm tất cả các giá trị thực của tham số $\alpha$ để tích phân suy rộng $I = \int_0^{+\infty} \dfrac{dx}{x^{\alpha}(1 + x^2)}$ hội tụ.',
        '\int_0^{+\infty} \frac{dx}{x^{\alpha}(1 + x^2)}',
        '[{"label":"A","text":"$-1 < \\alpha < 1$"},{"label":"B","text":"$\\alpha > -1$"},{"label":"C","text":"$0 < \\alpha < 1$"},{"label":"D","text":"$\\alpha < 1$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '8626d616-bac1-53c3-bcca-7c4c11101d9e'::uuid, 'A',
        '{"solution":"Hàm dưới dấu tích phân dương trên $(0, +\\infty)$ và có hai điểm bất thường tiềm năng là $x = 0$ và $x = +\\infty$. Tách $I = I_1 + I_2$ với $I_1 = \\int_0^1 \\frac{dx}{x^{\\alpha}(1+x^2)}$ và $I_2 = \\int_1^{+\\infty} \\frac{dx}{x^{\\alpha}(1+x^2)}$.\nXét $I_1$ tại $x \\to 0^+$: $\\frac{1}{x^{\\alpha}(1+x^2)} \\sim \\frac{1}{x^{\\alpha}}$, nên $I_1$ hội tụ $\\iff \\alpha < 1$.\nXét $I_2$ tại $x \\to +\\infty$: $\\frac{1}{x^{\\alpha}(1+x^2)} \\sim \\frac{1}{x^{\\alpha + 2}}$, nên $I_2$ hội tụ $\\iff \\alpha + 2 > 1 \\iff \\alpha > -1$.\n$I$ hội tụ khi và chỉ khi cả $I_1$ và $I_2$ cùng hội tụ, tức là $-1 < \\alpha < 1$. Chọn đáp án A.","topic":"Hội tụ của tích phân suy rộng","verify_type":"condition","source_problem":"Tìm tất cả các giá trị thực của tham số $\\alpha$ để tích phân suy rộng $I = \\int_0^{+\\infty} \\dfrac{dx}{x^{\\alpha}(1 + x^2)}$ hội tụ.","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án A và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"GT1-MID-MCQ-08-C","prompt_text":"Vì sao phải tách tích phân tại một điểm trung gian (ví dụ $x = 1$) thành hai tích phân $I_1$ và $I_2$?","rubric":[{"criterion_id":"c1","description":"Vì tích phân có hai điểm bất thường khác bản chất ($0$ và $+\\infty$), mỗi điểm có tiêu chuẩn hội tụ ngược chiều nhau ($\\alpha < 1$ tại $0$ và $p > 1$ tại $+\\infty$)","max_score":0.5},{"criterion_id":"c2","description":"Một tích phân suy rộng có nhiều điểm bất thường chỉ hội tụ khi từng tích phân con ứng với mỗi điểm bất thường đều hội tụ","max_score":0.5}]},"incorrect":{"question_id":"GT1-MID-MCQ-08-I","prompt_text":"Nếu một bạn chọn đáp án C ($0 < \\alpha < 1$) vì nghĩ rằng khi $\\alpha \\le 0$ thì $x = 0$ không phải điểm bất thường nên loại mất các giá trị âm, lập luận đó sai ở đâu?","rubric":[{"criterion_id":"i1","description":"Khi $\\alpha \\le 0$ thì $I_1 = \\int_0^1 \\frac{x^{-\\alpha}}{1+x^2}\\,dx$ là tích phân xác định thông thường (luôn hội tụ!)","max_score":0.5},{"criterion_id":"i2","description":"Chỉ cần điều kiện ở $+\\infty$ là $\\alpha > -1$, nên các giá trị $-1 < \\alpha \\le 0$ hoàn toàn làm $I$ hội tụ","max_score":0.5}]}}}'::jsonb,
        'And(alpha > -1, alpha < 1)',
        null,
        '[{"kind":"mistake_diagnosis","question":"Nếu một bạn chọn đáp án C ($0 < \\alpha < 1$) vì nghĩ rằng khi $\\alpha \\le 0$ thì $x = 0$ không phải điểm bất thường nên loại mất các giá trị âm, lập luận đó sai ở đâu?","expected_key_points":["Khi $\\alpha \\le 0$ thì $I_1 = \\int_0^1 \\frac{x^{-\\alpha}}{1+x^2}\\,dx$ là tích phân xác định thông thường (luôn hội tụ!)","Chỉ cần điều kiện ở $+\\infty$ là $\\alpha > -1$, nên các giá trị $-1 < \\alpha \\le 0$ hoàn toàn làm $I$ hội tụ"]},{"kind":"key_step_verification","question":"Vì sao phải tách tích phân tại một điểm trung gian (ví dụ $x = 1$) thành hai tích phân $I_1$ và $I_2$?","expected_key_points":["Vì tích phân có hai điểm bất thường khác bản chất ($0$ và $+\\infty$), mỗi điểm có tiêu chuẩn hội tụ ngược chiều nhau ($\\alpha < 1$ tại $0$ và $p > 1$ tại $+\\infty$)","Một tích phân suy rộng có nhiều điểm bất thường chỉ hội tụ khi từng tích phân con ứng với mỗi điểm bất thường đều hội tụ"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'e28b17f9-8a09-541b-a1f6-cf9c090a27aa'::uuid, 'GT1-MID-MCQ-09', 9, 'multiple_choice',
        'Tìm giá trị cực đại của hàm số f(x) = x^2 e^{-x} trên R',
        'Giá trị cực đại của hàm số $f(x) = x^2 e^{-x}$ trên $\mathbb{R}$ bằng:',
        'f(x) = x^2 e^{-x}, \quad x \in \mathbb{R}',
        '[{"label":"A","text":"$2$"},{"label":"B","text":"$0$"},{"label":"C","text":"$\\dfrac{2}{e}$"},{"label":"D","text":"$\\dfrac{4}{e^2}$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'e28b17f9-8a09-541b-a1f6-cf9c090a27aa'::uuid, 'D',
        '{"solution":"Tính đạo hàm: $f''(x) = 2x e^{-x} - x^2 e^{-x} = x(2 - x)e^{-x}$.\nGiải $f''(x) = 0 \\iff x = 0$ hoặc $x = 2$ (vì $e^{-x} > 0 \\; \\forall x \\in \\mathbb{R}$).\nXét dấu $f''(x)$: trên $(-\\infty, 0)$ mang dấu âm, trên $(0, 2)$ mang dấu dương, trên $(2, +\\infty)$ mang dấu âm. Do đó $f$ đạt cực tiểu tại $x = 0$ ($f(0)=0$) và đạt cực đại tại $x = 2$.\nGiá trị cực đại là $f(2) = 2^2 e^{-2} = \\frac{4}{e^2}$. Chọn đáp án D.","topic":"Tính đơn điệu và cực trị hàm một biến","verify_type":"derivative","source_problem":"Giá trị cực đại của hàm số $f(x) = x^2 e^{-x}$ trên $\\mathbb{R}$ bằng:","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án D và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"GT1-MID-MCQ-09-C","prompt_text":"Hàm số $f(x) = x^2 e^{-x}$ có đạt giá trị LỚN NHẤT trên toàn $\\mathbb{R}$ tại $x = 2$ không? Vì sao?","rubric":[{"criterion_id":"c1","description":"Không! Khi $x \\to -\\infty$, $x^2 \\to +\\infty$ và $e^{-x} \\to +\\infty$ nên $\\lim_{x \\to -\\infty} f(x) = +\\infty$","max_score":0.5},{"criterion_id":"c2","description":"Do đó $f(2) = 4/e^2$ chỉ là cực đại địa phương, không phải giá trị lớn nhất trên $\\mathbb{R}$","max_score":0.5}]},"incorrect":{"question_id":"GT1-MID-MCQ-09-I","prompt_text":"Sự khác biệt giữa câu hỏi ''điểm cực đại'' và ''giá trị cực đại'' là gì? Chọn đáp án A ($2$) là mắc lỗi nào?","rubric":[{"criterion_id":"i1","description":"$x = 2$ là điểm cực đại (hoành độ), còn $f(2) = \\frac{4}{e^2}$ mới là giá trị cực đại (tung độ)","max_score":0.5},{"criterion_id":"i2","description":"Chọn A ($2$) là nhầm giữa điểm cực đại và giá trị cực đại","max_score":0.5}]}}}'::jsonb,
        '4*exp(-2)',
        null,
        '[{"kind":"mistake_diagnosis","question":"Sự khác biệt giữa câu hỏi ''điểm cực đại'' và ''giá trị cực đại'' là gì? Chọn đáp án A ($2$) là mắc lỗi nào?","expected_key_points":["$x = 2$ là điểm cực đại (hoành độ), còn $f(2) = \\frac{4}{e^2}$ mới là giá trị cực đại (tung độ)","Chọn A ($2$) là nhầm giữa điểm cực đại và giá trị cực đại"]},{"kind":"key_step_verification","question":"Hàm số $f(x) = x^2 e^{-x}$ có đạt giá trị LỚN NHẤT trên toàn $\\mathbb{R}$ tại $x = 2$ không? Vì sao?","expected_key_points":["Không! Khi $x \\to -\\infty$, $x^2 \\to +\\infty$ và $e^{-x} \\to +\\infty$ nên $\\lim_{x \\to -\\infty} f(x) = +\\infty$","Do đó $f(2) = 4/e^2$ chỉ là cực đại địa phương, không phải giá trị lớn nhất trên $\\mathbb{R}$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '97e74964-0ff0-525e-a0ee-8d475b262c39'::uuid, 'GT1-MID-MCQ-10', 10, 'multiple_choice',
        'Tính đạo hàm riêng hỗn hợp cấp 2 của hàm lũy thừa - mũ z = x^y',
        'Cho hàm số $z(x, y) = x^y$ với $x > 0$. Giá trị của đạo hàm riêng hỗn hợp $z''''_{xy}(e, 2)$ bằng:',
        'z(x, y) = x^y \; (x > 0), \quad z''''_{xy}(e, 2)',
        '[{"label":"A","text":"$e$"},{"label":"B","text":"$3e$"},{"label":"C","text":"$2e$"},{"label":"D","text":"$4e$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '97e74964-0ff0-525e-a0ee-8d475b262c39'::uuid, 'B',
        '{"solution":"Coi $y$ là hằng số, đạo hàm theo $x$: $z''_x(x, y) = y x^{y - 1}$.\nCoi $x$ là hằng số dương, đạo hàm $z''_x$ theo $y$ bằng quy tắc tích (lưu ý $(x^{y-1})''_y = x^{y-1}\\ln x$): $z''''_{xy}(x, y) = 1 \\cdot x^{y-1} + y \\cdot x^{y-1}\\ln x = x^{y-1}(1 + y\\ln x)$.\nThay $(x, y) = (e, 2)$: $z''''_{xy}(e, 2) = e^{2-1}(1 + 2\\ln e) = e(1 + 2) = 3e$. Chọn đáp án B.","topic":"Đạo hàm riêng hàm nhiều biến","verify_type":"derivative","source_problem":"Cho hàm số $z(x, y) = x^y$ với $x > 0$. Giá trị của đạo hàm riêng hỗn hợp $z''''_{xy}(e, 2)$ bằng:","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án B và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"GT1-MID-MCQ-10-C","prompt_text":"Nếu tính ngược thứ tự $z''''_{yx}(e, 2)$ trước rồi mới thay số thì có ra cùng kết quả $3e$ không? Dựa vào định lý nào?","rubric":[{"criterion_id":"c1","description":"Theo định lý Schwarz, vì các đạo hàm riêng cấp 2 liên tục trên miền $x > 0$ nên $z''''_{xy} = z''''_{yx}$","max_score":0.5},{"criterion_id":"c2","description":"Kiểm tra: $z''_y = x^y \\ln x \\Rightarrow z''''_{yx} = y x^{y-1}\\ln x + x^y \\cdot \\frac{1}{x} = x^{y-1}(1 + y\\ln x)$, tại $(e,2)$ vẫn bằng $3e$","max_score":0.5}]},"incorrect":{"question_id":"GT1-MID-MCQ-10-I","prompt_text":"Nếu một bạn ra kết quả $2e$ (đáp án C) hoặc $e$ (đáp án A), bạn ấy đã bỏ sót thành phần nào khi tính $(y x^{y-1})''_y$?","rubric":[{"criterion_id":"i1","description":"Ra $e$: quên hạng tử thứ hai $y x^{y-1}\\ln x$ (coi $x^{y-1}$ như hằng số theo $y$)","max_score":0.5},{"criterion_id":"i2","description":"Ra $2e$: quên hạng tử thứ nhất $1 \\cdot x^{y-1}$ trong quy tắc đạo hàm của tích $(u \\cdot v)'' = u''v + uv''$","max_score":0.5}]}}}'::jsonb,
        '3*E',
        null,
        '[{"kind":"mistake_diagnosis","question":"Nếu một bạn ra kết quả $2e$ (đáp án C) hoặc $e$ (đáp án A), bạn ấy đã bỏ sót thành phần nào khi tính $(y x^{y-1})''_y$?","expected_key_points":["Ra $e$: quên hạng tử thứ hai $y x^{y-1}\\ln x$ (coi $x^{y-1}$ như hằng số theo $y$)","Ra $2e$: quên hạng tử thứ nhất $1 \\cdot x^{y-1}$ trong quy tắc đạo hàm của tích $(u \\cdot v)'' = u''v + uv''$"]},{"kind":"key_step_verification","question":"Nếu tính ngược thứ tự $z''''_{yx}(e, 2)$ trước rồi mới thay số thì có ra cùng kết quả $3e$ không? Dựa vào định lý nào?","expected_key_points":["Theo định lý Schwarz, vì các đạo hàm riêng cấp 2 liên tục trên miền $x > 0$ nên $z''''_{xy} = z''''_{yx}$","Kiểm tra: $z''_y = x^y \\ln x \\Rightarrow z''''_{yx} = y x^{y-1}\\ln x + x^y \\cdot \\frac{1}{x} = x^{y-1}(1 + y\\ln x)$, tại $(e,2)$ vẫn bằng $3e$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- Clone 5 existing grouped T/F items from v_gt1_q03 into positions 11..15 (points = 2)
    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    )
    select
        v_exam_id, i.id, i.code,
        (10 + row_number() over (order by i.position))::smallint,
        i.submission_type, i.title, i.problem_text, i.problem_latex, i.options, 2
    from public.methus_exam_items i
    where i.exam_id = v_gt1_q03.id and i.submission_type = 'true_false'
    on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    )
    select
        v_exam_id, k.question_id, k.answer, k.reference, k.expected_answer_sympy, k.rubric_steps, k.core_viva_prompts
    from methus_private.exam_item_keys k
    join public.methus_exam_items i on i.exam_id = k.exam_id and i.id = k.question_id
    where k.exam_id = v_gt1_q03.id and i.submission_type = 'true_false'
    on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- >>> DSTT-MIDTERM-501
    select id into v_exam_id from public.methus_exam_sessions where code = 'DSTT-MIDTERM-501';
    if v_exam_id is null then
        v_exam_id := '5bb16a8b-cc48-58ec-946e-99f5c6c253fb'::uuid;
        insert into public.methus_exam_sessions (
            id, code, lecturer_id, source_exam_id, subject, topic, title,
            scoring, exam_template, scoring_scale, section_config,
            visibility, class_id, status, published_at
        ) values (
            v_exam_id, 'DSTT-MIDTERM-501', v_dstt_q03.lecturer_id, v_dstt_q03.id, 'linear_algebra',
            'Đề thi giữa kỳ Đại số tuyến tính (Mã 501)', 'Đại số tuyến tính · Đề thi giữa kỳ (Mã 501)',
            '{"multiple_choice":20,"true_false":10,"written":0}'::jsonb, 'midterm', 30, '{"mcq":{"enabled":true,"count":10,"points_per_question":2},"true_false":{"enabled":true,"count":5,"points_per_question":2},"written":{"enabled":false,"count":0,"points_per_question":0}}'::jsonb,
            'shared', null, 'published', now()
        );
    else
        update public.methus_exam_sessions
        set subject = 'linear_algebra',
            topic = 'Đề thi giữa kỳ Đại số tuyến tính (Mã 501)',
            title = 'Đại số tuyến tính · Đề thi giữa kỳ (Mã 501)',
            source_exam_id = v_dstt_q03.id,
            scoring = '{"multiple_choice":20,"true_false":10,"written":0}'::jsonb,
            exam_template = 'midterm',
            scoring_scale = 30,
            section_config = '{"mcq":{"enabled":true,"count":10,"points_per_question":2},"true_false":{"enabled":true,"count":5,"points_per_question":2},"written":{"enabled":false,"count":0,"points_per_question":0}}'::jsonb,
            visibility = 'shared',
            class_id = null,
            status = 'published',
            published_at = coalesce(published_at, now())
        where id = v_exam_id;
    end if;

    -- Clone 5 existing MCQs from v_dstt_q03 into positions 1..5 (points = 2)
    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    )
    select
        v_exam_id, i.id, i.code,
        (row_number() over (order by i.position))::smallint,
        i.submission_type, i.title, i.problem_text, i.problem_latex, i.options, 2
    from public.methus_exam_items i
    where i.exam_id = v_dstt_q03.id and i.submission_type = 'multiple_choice'
    on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    )
    select
        v_exam_id, k.question_id, k.answer, k.reference, k.expected_answer_sympy, k.rubric_steps, k.core_viva_prompts
    from methus_private.exam_item_keys k
    join public.methus_exam_items i on i.exam_id = k.exam_id and i.id = k.question_id
    where k.exam_id = v_dstt_q03.id and i.submission_type = 'multiple_choice'
    on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- Upsert 5 verified extra MCQs into positions 6..10 (points = 2)
    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '2c952567-98c1-5040-9d50-7ebd87025fb7'::uuid, 'DSTT-MID-MCQ-06', 6, 'multiple_choice',
        'Tính định thức biểu thức ma trận vuông cấp 4',
        'Cho $A, B$ là hai ma trận vuông cấp $4$ thỏa mãn $\det(A) = 3$ và $\det(B) = -2$. Khi đó $\det\left(2 A^T B^{-1}\right)$ bằng:',
        '\det(2 A^T B^{-1}), \quad A, B \in M_4(\mathbb{R}), \; \det(A) = 3, \; \det(B) = -2',
        '[{"label":"A","text":"$-3$"},{"label":"B","text":"$-12$"},{"label":"C","text":"$-24$"},{"label":"D","text":"$24$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '2c952567-98c1-5040-9d50-7ebd87025fb7'::uuid, 'C',
        '{"solution":"Áp dụng các tính chất định thức cho ma trận vuông cấp $n = 4$: $\\det(kM) = k^n \\det(M)$, $\\det(MN) = \\det(M)\\det(N)$, $\\det(A^T) = \\det(A)$ và $\\det(B^{-1}) = \\frac{1}{\\det(B)}$.\nTa có $\\det(2 A^T B^{-1}) = 2^4 \\cdot \\det(A^T) \\cdot \\det(B^{-1}) = 16 \\cdot 3 \\cdot \\left(-\\frac{1}{2}\\right) = -24$.\nChọn đáp án C.","topic":"Tính chất của định thức","verify_type":"determinant","source_problem":"Cho $A, B$ là hai ma trận vuông cấp $4$ thỏa mãn $\\det(A) = 3$ và $\\det(B) = -2$. Khi đó $\\det\\left(2 A^T B^{-1}\\right)$ bằng:","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án C và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"DSTT-MID-MCQ-06-C","prompt_text":"Điều kiện nào bảo đảm $B^{-1}$ tồn tại và phép chuyển vị $A^T$ có làm thay đổi định thức không?","rubric":[{"criterion_id":"c1","description":"$\\det(B) = -2 \\neq 0$ nên $B$ khả nghịch và $\\det(B^{-1}) = 1/\\det(B) = -1/2$","max_score":0.5},{"criterion_id":"c2","description":"Định thức bất biến qua phép chuyển vị: $\\det(A^T) = \\det(A)$","max_score":0.5}]},"incorrect":{"question_id":"DSTT-MID-MCQ-06-I","prompt_text":"Các phương án nhiễu A ($-3$) và B ($-12$) tương ứng với những sai lầm điển hình nào?","rubric":[{"criterion_id":"i1","description":"Đáp án A ($-3$): dùng sai $\\det(2M) = 2\\det(M)$ thay vì $2^4\\det(M)$","max_score":0.5},{"criterion_id":"i2","description":"Đáp án B ($-12$): nhầm cấp ma trận $n = 3$ ($2^3 = 8$) thay vì $n = 4$ ($2^4 = 16$)","max_score":0.5}]}}}'::jsonb,
        '-24',
        null,
        '[{"kind":"mistake_diagnosis","question":"Các phương án nhiễu A ($-3$) và B ($-12$) tương ứng với những sai lầm điển hình nào?","expected_key_points":["Đáp án A ($-3$): dùng sai $\\det(2M) = 2\\det(M)$ thay vì $2^4\\det(M)$","Đáp án B ($-12$): nhầm cấp ma trận $n = 3$ ($2^3 = 8$) thay vì $n = 4$ ($2^4 = 16$)"]},{"kind":"key_step_verification","question":"Điều kiện nào bảo đảm $B^{-1}$ tồn tại và phép chuyển vị $A^T$ có làm thay đổi định thức không?","expected_key_points":["$\\det(B) = -2 \\neq 0$ nên $B$ khả nghịch và $\\det(B^{-1}) = 1/\\det(B) = -1/2$","Định thức bất biến qua phép chuyển vị: $\\det(A^T) = \\det(A)$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'ab780bb9-e957-50af-b140-8d9e07262f38'::uuid, 'DSTT-MID-MCQ-07', 7, 'multiple_choice',
        'Tìm tham số m để hệ phương trình tuyến tính 3 ẩn có vô số nghiệm',
        'Tìm tất cả các giá trị thực của tham số $m$ để hệ phương trình sau có vô số nghiệm:
$$\begin{cases} x + 2y - z = 1 \\ 2x + 5y + mz = 3 \\ x + 3y + (m^2 - 1)z = m + 3 \end{cases}$$',
        '\begin{cases} x + 2y - z = 1 \\ 2x + 5y + mz = 3 \\ x + 3y + (m^2 - 1)z = m + 3 \end{cases}',
        '[{"label":"A","text":"$m = -1$"},{"label":"B","text":"$m = 2$"},{"label":"C","text":"$m \\in \\{-1; 2\\}$"},{"label":"D","text":"Không tồn tại $m$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'ab780bb9-e957-50af-b140-8d9e07262f38'::uuid, 'A',
        '{"solution":"Lập ma trận mở rộng $\\bar{A} = \\left(\\begin{array}{ccc|c} 1 & 2 & -1 & 1 \\\\ 2 & 5 & m & 3 \\\\ 1 & 3 & m^2-1 & m+3 \\end{array}\\right)$.\nThực hiện $h_2 - 2h_1 \\to h_2$ và $h_3 - h_1 \\to h_3$: $\\left(\\begin{array}{ccc|c} 1 & 2 & -1 & 1 \\\\ 0 & 1 & m+2 & 1 \\\\ 0 & 1 & m^2 & m+2 \\end{array}\\right)$.\nThực hiện $h_3 - h_2 \\to h_3$: $\\left(\\begin{array}{ccc|c} 1 & 2 & -1 & 1 \\\\ 0 & 1 & m+2 & 1 \\\\ 0 & 0 & (m-2)(m+1) & m+1 \\end{array}\\right)$.\nHệ có vô số nghiệm $\\iff r(A) = r(\\bar{A}) < 3 \\iff \\begin{cases} (m-2)(m+1) = 0 \\\\ m + 1 = 0 \\end{cases} \\iff m = -1$. (Khi $m = 2$ thì $0 \\cdot z = 3$, hệ vô nghiệm; khi $m \\notin \\{-1, 2\\}$ hệ có nghiệm duy nhất). Chọn đáp án A.","topic":"Hệ phương trình tuyến tính có tham số / Cramer","verify_type":"linear_system","source_problem":"Tìm tất cả các giá trị thực của tham số $m$ để hệ phương trình sau có vô số nghiệm:\n$$\\begin{cases} x + 2y - z = 1 \\\\ 2x + 5y + mz = 3 \\\\ x + 3y + (m^2 - 1)z = m + 3 \\end{cases}$$","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án A và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"DSTT-MID-MCQ-07-C","prompt_text":"Với $m = -1$, tập nghiệm của hệ phụ thuộc vào mấy tham số tự do theo định lý Kronecker–Capelli?","rubric":[{"criterion_id":"c1","description":"Khi $m = -1$, $r(A) = r(\\bar{A}) = 2$ trong khi số ẩn $n = 3$","max_score":0.5},{"criterion_id":"c2","description":"Số tham số tự do bằng $n - r = 3 - 2 = 1$ (đặt $z = t \\in \\mathbb{R}$)","max_score":0.5}]},"incorrect":{"question_id":"DSTT-MID-MCQ-07-I","prompt_text":"Tại sao chỉ giải $\\det(A) = (m-2)(m+1) = 0$ rồi chọn đáp án C ($m \\in \\{-1; 2\\}$) là sai?","rubric":[{"criterion_id":"i1","description":"$\\det(A) = 0$ chỉ là điều kiện cần để hệ không có nghiệm duy nhất; hệ có thể vô nghiệm hoặc vô số nghiệm","max_score":0.5},{"criterion_id":"i2","description":"Tại $m = 2$, hàng cuối trở thành $0\\cdot z = 3$ ($r(A) = 2 < r(\\bar{A}) = 3$) nên hệ vô nghiệm, phải loại $m = 2$","max_score":0.5}]}}}'::jsonb,
        '[-1]',
        null,
        '[{"kind":"mistake_diagnosis","question":"Tại sao chỉ giải $\\det(A) = (m-2)(m+1) = 0$ rồi chọn đáp án C ($m \\in \\{-1; 2\\}$) là sai?","expected_key_points":["$\\det(A) = 0$ chỉ là điều kiện cần để hệ không có nghiệm duy nhất; hệ có thể vô nghiệm hoặc vô số nghiệm","Tại $m = 2$, hàng cuối trở thành $0\\cdot z = 3$ ($r(A) = 2 < r(\\bar{A}) = 3$) nên hệ vô nghiệm, phải loại $m = 2$"]},{"kind":"key_step_verification","question":"Với $m = -1$, tập nghiệm của hệ phụ thuộc vào mấy tham số tự do theo định lý Kronecker–Capelli?","expected_key_points":["Khi $m = -1$, $r(A) = r(\\bar{A}) = 2$ trong khi số ẩn $n = 3$","Số tham số tự do bằng $n - r = 3 - 2 = 1$ (đặt $z = t \\in \\mathbb{R}$)"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'b915a64c-4776-579a-aab0-0907ca0c98c8'::uuid, 'DSTT-MID-MCQ-08', 8, 'multiple_choice',
        'Tìm tham số m để không gian sinh trong R^4 có số chiều bằng 2',
        'Trong $\mathbb{R}^4$, cho hệ véctơ $S = \{u_1=(1,1,0,1),\; u_2=(2,1,1,0),\; u_3=(1,0,1,-1),\; u_4=(0,1,-1,m)\}$. Tìm giá trị thực của $m$ để $\dim(\operatorname{span}(S)) = 2$.',
        '\dim\operatorname{span}\{(1,1,0,1),(2,1,1,0),(1,0,1,-1),(0,1,-1,m)\} = 2',
        '[{"label":"A","text":"$m = 0$"},{"label":"B","text":"$m = 1$"},{"label":"C","text":"$m = -2$"},{"label":"D","text":"$m = 2$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'b915a64c-4776-579a-aab0-0907ca0c98c8'::uuid, 'D',
        '{"solution":"Lập ma trận $M$ gồm 4 hàng là $u_1, u_2, u_3, u_4$: $M = \\begin{pmatrix} 1 & 1 & 0 & 1 \\\\ 2 & 1 & 1 & 0 \\\\ 1 & 0 & 1 & -1 \\\\ 0 & 1 & -1 & m \\end{pmatrix}$. Ta cần $r(M) = 2$.\nBiến đổi sơ cấp theo hàng: $h_2 - 2h_1 \\to h_2: (0, -1, 1, -2)$ và $h_3 - h_1 \\to h_3: (0, -1, 1, -2)$.\nTiếp theo $h_3 - h_2 \\to h_3: (0, 0, 0, 0)$ và $h_4 + h_2 \\to h_4: (0, 0, 0, m - 2)$.\nMa trận bậc thang có dạng $\\begin{pmatrix} 1 & 1 & 0 & 1 \\\\ 0 & -1 & 1 & -2 \\\\ 0 & 0 & 0 & m-2 \\\\ 0 & 0 & 0 & 0 \\end{pmatrix}$, nên $r(M) = 2 \\iff m - 2 = 0 \\iff m = 2$. Chọn đáp án D.","topic":"Không gian con, cơ sở và số chiều","verify_type":"rank","source_problem":"Trong $\\mathbb{R}^4$, cho hệ véctơ $S = \\{u_1=(1,1,0,1),\\; u_2=(2,1,1,0),\\; u_3=(1,0,1,-1),\\; u_4=(0,1,-1,m)\\}$. Tìm giá trị thực của $m$ để $\\dim(\\operatorname{span}(S)) = 2$.","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án D và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"DSTT-MID-MCQ-08-C","prompt_text":"Với $m \\neq 2$, số chiều của $\\operatorname{span}(S)$ bằng bao nhiêu và vì sao không thể bằng $4$?","rubric":[{"criterion_id":"c1","description":"Khi $m \\neq 2$, ma trận bậc thang có 3 hàng khác không nên $\\dim(\\operatorname{span}(S)) = 3$","max_score":0.5},{"criterion_id":"c2","description":"Không thể bằng $4$ vì $u_3 = u_2 - u_1$ luôn phụ thuộc tuyến tính vào $u_1, u_2$ với mọi $m$","max_score":0.5}]},"incorrect":{"question_id":"DSTT-MID-MCQ-08-I","prompt_text":"Nếu bạn đặt $u_4 = \\alpha u_1 + \\beta u_2$ và tính nhầm dấu $2u_1 - u_2$ ở tọa độ cuối, lỗi dễ gặp là gì?","rubric":[{"criterion_id":"i1","description":"Từ 3 tọa độ đầu: $\\alpha + 2\\beta = 0, \\; \\alpha + \\beta = 1, \\; \\beta = -1 \\Rightarrow \\alpha = 2, \\beta = -1$","max_score":0.5},{"criterion_id":"i2","description":"Tọa độ thứ 4 phải là $2(1) + (-1)(0) = 2$; nhầm dấu thành $-2$ sẽ dẫn đến đáp án C","max_score":0.5}]}}}'::jsonb,
        '2',
        null,
        '[{"kind":"mistake_diagnosis","question":"Nếu bạn đặt $u_4 = \\alpha u_1 + \\beta u_2$ và tính nhầm dấu $2u_1 - u_2$ ở tọa độ cuối, lỗi dễ gặp là gì?","expected_key_points":["Từ 3 tọa độ đầu: $\\alpha + 2\\beta = 0, \\; \\alpha + \\beta = 1, \\; \\beta = -1 \\Rightarrow \\alpha = 2, \\beta = -1$","Tọa độ thứ 4 phải là $2(1) + (-1)(0) = 2$; nhầm dấu thành $-2$ sẽ dẫn đến đáp án C"]},{"kind":"key_step_verification","question":"Với $m \\neq 2$, số chiều của $\\operatorname{span}(S)$ bằng bao nhiêu và vì sao không thể bằng $4$?","expected_key_points":["Khi $m \\neq 2$, ma trận bậc thang có 3 hàng khác không nên $\\dim(\\operatorname{span}(S)) = 3$","Không thể bằng $4$ vì $u_3 = u_2 - u_1$ luôn phụ thuộc tuyến tính vào $u_1, u_2$ với mọi $m$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'b551f0ef-2053-51dd-bcf4-a154724596ac'::uuid, 'DSTT-MID-MCQ-09', 9, 'multiple_choice',
        'Xác định dim(Ker f) và dim(Im f) của toán tử vi phân trên P_3[x]',
        'Cho toán tử tuyến tính $f: P_3[x] \to P_3[x]$ xác định bởi $f(p(x)) = p''(x) - 2p''''(x)$ với mọi $p(x) \in P_3[x]$. Khẳng định nào sau đây đúng?',
        'f: P_3[x] \to P_3[x], \quad f(p(x)) = p''(x) - 2p''''(x)',
        '[{"label":"A","text":"$\\dim(\\operatorname{Ker} f) = 1, \\; \\dim(\\operatorname{Im} f) = 2$"},{"label":"B","text":"$\\dim(\\operatorname{Ker} f) = 1, \\; \\dim(\\operatorname{Im} f) = 3$"},{"label":"C","text":"$\\dim(\\operatorname{Ker} f) = 2, \\; \\dim(\\operatorname{Im} f) = 2$"},{"label":"D","text":"$\\dim(\\operatorname{Ker} f) = 0, \\; \\dim(\\operatorname{Im} f) = 4$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'b551f0ef-2053-51dd-bcf4-a154724596ac'::uuid, 'B',
        '{"solution":"Cơ sở chính tắc của $P_3[x]$ là $\\{1, x, x^2, x^3\\}$, do đó $\\dim P_3[x] = 4$.\nTính ảnh của các véctơ cơ sở: $f(1) = 0$, $f(x) = 1$, $f(x^2) = 2x - 4$, $f(x^3) = 3x^2 - 12x$.\nMa trận của $f$ trong cơ sở chính tắc là $M = \\begin{pmatrix} 0 & 1 & -4 & 0 \\\\ 0 & 0 & 2 & -12 \\\\ 0 & 0 & 0 & 3 \\\\ 0 & 0 & 0 & 0 \\end{pmatrix}$, có hạng $r(M) = 3$.\nSuy ra $\\dim(\\operatorname{Im} f) = r(M) = 3$ và theo định lý số chiều: $\\dim(\\operatorname{Ker} f) = \\dim P_3[x] - \\dim(\\operatorname{Im} f) = 4 - 3 = 1$ (cụ thể $\\operatorname{Ker} f = \\operatorname{span}\\{1\\}$). Chọn đáp án B.","topic":"Ánh xạ tuyến tính — Hạt nhân và ảnh","verify_type":"rank","source_problem":"Cho toán tử tuyến tính $f: P_3[x] \\to P_3[x]$ xác định bởi $f(p(x)) = p''(x) - 2p''''(x)$ với mọi $p(x) \\in P_3[x]$. Khẳng định nào sau đây đúng?","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án B và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"DSTT-MID-MCQ-09-C","prompt_text":"Nếu tìm trực tiếp $\\operatorname{Ker} f$ bằng cách giải $p''(x) - 2p''''(x) = 0$ cho $p(x) = a_0 + a_1 x + a_2 x^2 + a_3 x^3$, ta suy ra hệ số nào phải bằng $0$?","rubric":[{"criterion_id":"c1","description":"$p''(x) - 2p''''(x) = (a_1 - 4a_2) + (2a_2 - 12a_3)x + 3a_3 x^2 = 0 \\; \\forall x$","max_score":0.5},{"criterion_id":"c2","description":"Đồng nhất hệ số từ bậc cao xuống: $a_3 = 0 \\Rightarrow a_2 = 0 \\Rightarrow a_1 = 0$, chỉ còn $a_0$ tự do, nên $\\operatorname{Ker} f = \\{a_0\\}$ có số chiều $1$","max_score":0.5}]},"incorrect":{"question_id":"DSTT-MID-MCQ-09-I","prompt_text":"Tại sao nhiều sinh viên dễ chọn nhầm đáp án A ($\\dim\\operatorname{Ker} f = 1, \\dim\\operatorname{Im} f = 2$) hoặc đáp án C ($2, 2$)?","rubric":[{"criterion_id":"i1","description":"Đáp án A: nhầm $\\dim P_3[x] = 3$ thay vì $3 + 1 = 4$ (quên đa thức hằng $1$)","max_score":0.5},{"criterion_id":"i2","description":"Đáp án C: thấy có đạo hàm cấp 2 nên tưởng mọi đa thức bậc $\\le 1$ đều thuộc $\\operatorname{Ker} f$, nhưng thực ra $f(x) = 1 \\neq 0$","max_score":0.5}]}}}'::jsonb,
        '{"dim_ker":1,"dim_im":3}',
        null,
        '[{"kind":"mistake_diagnosis","question":"Tại sao nhiều sinh viên dễ chọn nhầm đáp án A ($\\dim\\operatorname{Ker} f = 1, \\dim\\operatorname{Im} f = 2$) hoặc đáp án C ($2, 2$)?","expected_key_points":["Đáp án A: nhầm $\\dim P_3[x] = 3$ thay vì $3 + 1 = 4$ (quên đa thức hằng $1$)","Đáp án C: thấy có đạo hàm cấp 2 nên tưởng mọi đa thức bậc $\\le 1$ đều thuộc $\\operatorname{Ker} f$, nhưng thực ra $f(x) = 1 \\neq 0$"]},{"kind":"key_step_verification","question":"Nếu tìm trực tiếp $\\operatorname{Ker} f$ bằng cách giải $p''(x) - 2p''''(x) = 0$ cho $p(x) = a_0 + a_1 x + a_2 x^2 + a_3 x^3$, ta suy ra hệ số nào phải bằng $0$?","expected_key_points":["$p''(x) - 2p''''(x) = (a_1 - 4a_2) + (2a_2 - 12a_3)x + 3a_3 x^2 = 0 \\; \\forall x$","Đồng nhất hệ số từ bậc cao xuống: $a_3 = 0 \\Rightarrow a_2 = 0 \\Rightarrow a_1 = 0$, chỉ còn $a_0$ tự do, nên $\\operatorname{Ker} f = \\{a_0\\}$ có số chiều $1$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'e085e4f6-dd5a-5e4a-85f7-6de36b086dcc'::uuid, 'DSTT-MID-MCQ-10', 10, 'multiple_choice',
        'Tìm nghiệm phức có phần thực dương của phương trình z^3 = 8i',
        'Trong tập số phức $\mathbb{C}$, nghiệm có phần thực dương của phương trình $z^3 = 8i$ là:',
        'z^3 = 8i, \quad \operatorname{Re}(z) > 0',
        '[{"label":"A","text":"$1 + i\\sqrt{3}$"},{"label":"B","text":"$\\sqrt{3} - i$"},{"label":"C","text":"$\\sqrt{3} + i$"},{"label":"D","text":"$2i$"}]'::jsonb,
        2
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'e085e4f6-dd5a-5e4a-85f7-6de36b086dcc'::uuid, 'C',
        '{"solution":"Viết $8i$ dưới dạng lượng giác: $8i = 8\\left(\\cos\\frac{\\pi}{2} + i\\sin\\frac{\\pi}{2}\\right)$.\nÁp dụng công thức căn bậc 3: $z_k = 2\\left(\\cos\\frac{\\frac{\\pi}{2} + k2\\pi}{3} + i\\sin\\frac{\\frac{\\pi}{2} + k2\\pi}{3}\\right)$ với $k = 0, 1, 2$.\nLần lượt thay $k$: $k = 0 \\Rightarrow z_0 = 2\\left(\\cos\\frac{\\pi}{6} + i\\sin\\frac{\\pi}{6}\\right) = \\sqrt{3} + i$; $k = 1 \\Rightarrow z_1 = 2\\left(\\cos\\frac{5\\pi}{6} + i\\sin\\frac{5\\pi}{6}\\right) = -\\sqrt{3} + i$; $k = 2 \\Rightarrow z_2 = 2\\left(\\cos\\frac{3\\pi}{2} + i\\sin\\frac{3\\pi}{2}\\right) = -2i$.\nNghiệm duy nhất có phần thực dương là $z_0 = \\sqrt{3} + i$. Chọn đáp án C.","topic":"Căn bậc n của số phức / Công thức De Moivre","verify_type":"other","source_problem":"Trong tập số phức $\\mathbb{C}$, nghiệm có phần thực dương của phương trình $z^3 = 8i$ là:","rubric":[{"criterion_id":"r1","description":"Chọn đúng đáp án C và giải thích được bước biến đổi chính.","max_score":1}],"viva":{"correct":{"question_id":"DSTT-MID-MCQ-10-C","prompt_text":"Tại sao $z = 2i$ (đáp án D) không phải nghiệm của $z^3 = 8i$ mà lại là nghiệm của $z^3 = -8i$?","rubric":[{"criterion_id":"c1","description":"$(2i)^3 = 8 i^3 = 8(-i) = -8i \\neq 8i$","max_score":0.5},{"criterion_id":"c2","description":"Ngược lại $(-2i)^3 = -8i^3 = +8i$, nên nghiệm thuần ảo của $z^3 = 8i$ là $-2i$ (ứng với $k = 2$), và nó có phần thực bằng $0$","max_score":0.5}]},"incorrect":{"question_id":"DSTT-MID-MCQ-10-I","prompt_text":"Thử nhanh lũy thừa bậc 3 của đáp án A ($1 + i\\sqrt{3}$) và đáp án B ($\\sqrt{3} - i$) sẽ cho kết quả bằng bao nhiêu?","rubric":[{"criterion_id":"i1","description":"$(1 + i\\sqrt{3})^3 = 2^3(\\cos\\pi + i\\sin\\pi) = -8 \\neq 8i$ (nhầm góc $\\pi/3$ thay vì $\\pi/6$)","max_score":0.5},{"criterion_id":"i2","description":"$(\\sqrt{3} - i)^3 = 2^3(\\cos(-\\pi/2) + i\\sin(-\\pi/2)) = -8i \\neq 8i$ (sai dấu phần ảo)","max_score":0.5}]}}}'::jsonb,
        'sqrt(3) + I',
        null,
        '[{"kind":"mistake_diagnosis","question":"Thử nhanh lũy thừa bậc 3 của đáp án A ($1 + i\\sqrt{3}$) và đáp án B ($\\sqrt{3} - i$) sẽ cho kết quả bằng bao nhiêu?","expected_key_points":["$(1 + i\\sqrt{3})^3 = 2^3(\\cos\\pi + i\\sin\\pi) = -8 \\neq 8i$ (nhầm góc $\\pi/3$ thay vì $\\pi/6$)","$(\\sqrt{3} - i)^3 = 2^3(\\cos(-\\pi/2) + i\\sin(-\\pi/2)) = -8i \\neq 8i$ (sai dấu phần ảo)"]},{"kind":"key_step_verification","question":"Tại sao $z = 2i$ (đáp án D) không phải nghiệm của $z^3 = 8i$ mà lại là nghiệm của $z^3 = -8i$?","expected_key_points":["$(2i)^3 = 8 i^3 = 8(-i) = -8i \\neq 8i$","Ngược lại $(-2i)^3 = -8i^3 = +8i$, nên nghiệm thuần ảo của $z^3 = 8i$ là $-2i$ (ứng với $k = 2$), và nó có phần thực bằng $0$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- Clone 5 existing grouped T/F items from v_dstt_q03 into positions 11..15 (points = 2)
    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    )
    select
        v_exam_id, i.id, i.code,
        (10 + row_number() over (order by i.position))::smallint,
        i.submission_type, i.title, i.problem_text, i.problem_latex, i.options, 2
    from public.methus_exam_items i
    where i.exam_id = v_dstt_q03.id and i.submission_type = 'true_false'
    on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    )
    select
        v_exam_id, k.question_id, k.answer, k.reference, k.expected_answer_sympy, k.rubric_steps, k.core_viva_prompts
    from methus_private.exam_item_keys k
    join public.methus_exam_items i on i.exam_id = k.exam_id and i.id = k.question_id
    where k.exam_id = v_dstt_q03.id and i.submission_type = 'true_false'
    on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- ------------------------------------------------------------------------
    -- 3. Upsert 2 Final shared published exams (100% written, scale 10)
    -- ------------------------------------------------------------------------
    -- >>> GT1-FINAL-SAMI (9 written items, total 10.0 pts)
    select id into v_exam_id from public.methus_exam_sessions where code = 'GT1-FINAL-SAMI';
    if v_exam_id is null then
        v_exam_id := '2d2f1347-3080-5427-8fe7-fe8c7b08d109'::uuid;
        insert into public.methus_exam_sessions (
            id, code, lecturer_id, source_exam_id, subject, topic, title,
            scoring, exam_template, scoring_scale, section_config,
            visibility, class_id, status, published_at
        ) values (
            v_exam_id, 'GT1-FINAL-SAMI', v_gt1_q03.lecturer_id, null, 'calculus_1',
            'Đề thi thử cuối kỳ Giải tích 1 (SAMI)', 'Giải tích 1 · Đề thi thử cuối kỳ SAMI',
            '{"multiple_choice":0,"true_false":0,"written":10}'::jsonb, 'final', 10, '{"mcq":{"enabled":false,"count":0,"points_per_question":0},"true_false":{"enabled":false,"count":0,"points_per_question":0},"written":{"enabled":true,"count":9,"points_per_question":1.11}}'::jsonb,
            'shared', null, 'published', now()
        );
    else
        update public.methus_exam_sessions
        set subject = 'calculus_1',
            topic = 'Đề thi thử cuối kỳ Giải tích 1 (SAMI)',
            title = 'Giải tích 1 · Đề thi thử cuối kỳ SAMI',
            scoring = '{"multiple_choice":0,"true_false":0,"written":10}'::jsonb,
            exam_template = 'final',
            scoring_scale = 10,
            section_config = '{"mcq":{"enabled":false,"count":0,"points_per_question":0},"true_false":{"enabled":false,"count":0,"points_per_question":0},"written":{"enabled":true,"count":9,"points_per_question":1.11}}'::jsonb,
            visibility = 'shared',
            class_id = null,
            status = 'published',
            published_at = coalesce(published_at, now())
        where id = v_exam_id;
    end if;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'c133fc6b-b90b-5d4e-99a8-74eecaacb243'::uuid, 'GT1-FINAL-SAMI-Q01', 1, 'written',
        'Tính giới hạn dãy số có tham số và giới hạn hàm hai biến dạng vô định 0/0',
        'Tính giới hạn:
a) $\lim_{n \to \infty} n^2 \left( \sqrt[n]{x} - \sqrt[n+1]{x} \right), \; x > 0$.
b) $\lim_{(x,y) \to (0,0)} \dfrac{xy}{\sqrt{xy+4} - \sqrt[3]{xy+8}}$.',
        '\text{a) } \lim_{n \to \infty} n^2 \left( \sqrt[n]{x} - \sqrt[n+1]{x} \right), \; x > 0; \qquad \text{b) } \lim_{(x,y) \to (0,0)} \frac{xy}{\sqrt{xy+4} - \sqrt[3]{xy+8}}',
        null,
        1.5
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'c133fc6b-b90b-5d4e-99a8-74eecaacb243'::uuid, null,
        '{"solution":"Ý a): Với $x > 0$, viết $\\sqrt[n]{x} - \\sqrt[n+1]{x} = x^{\\frac{1}{n+1}} \\left( x^{\\frac{1}{n} - \\frac{1}{n+1}} - 1 \\right) = x^{\\frac{1}{n+1}} \\left( e^{\\frac{\\ln x}{n(n+1)}} - 1 \\right)$.\nKhi $n \\to \\infty$, ta có $\\frac{\\ln x}{n(n+1)} \\to 0$ nên áp dụng vô cùng bé tương đương $e^u - 1 \\sim u$ và $x^{\\frac{1}{n+1}} \\to x^0 = 1$ (vì $x > 0$).\nSuy ra $n^2 \\left( \\sqrt[n]{x} - \\sqrt[n+1]{x} \\right) = x^{\\frac{1}{n+1}} \\cdot \\frac{e^{\\frac{\\ln x}{n(n+1)}} - 1}{\\frac{\\ln x}{n(n+1)}} \\cdot \\frac{n^2}{n(n+1)} \\ln x \\xrightarrow{n \\to \\infty} 1 \\cdot 1 \\cdot 1 \\cdot \\ln x = \\ln x$. (Trường hợp $x = 1$: biểu thức đồng nhất bằng $0 = \\ln 1$, vẫn đúng).\nÝ b): Đặt $u = xy$. Khi $(x,y) \\to (0,0)$ thì $u \\to 0$. Giới hạn trở thành $L = \\lim_{u \\to 0} \\frac{u}{\\sqrt{u+4} - \\sqrt[3]{u+8}}$.\nKhai triển Maclaurin bậc 1 (hoặc tách thêm bớt số $2$): $\\sqrt{u+4} = 2\\sqrt{1 + \\frac{u}{4}} = 2\\left(1 + \\frac{u}{8} + o(u)\\right) = 2 + \\frac{u}{4} + o(u)$, và $\\sqrt[3]{u+8} = 2\\sqrt[3]{1 + \\frac{u}{8}} = 2\\left(1 + \\frac{u}{24} + o(u)\\right) = 2 + \\frac{u}{12} + o(u)$.\nDo đó mẫu số là $\\sqrt{u+4} - \\sqrt[3]{u+8} = \\left(\\frac{1}{4} - \\frac{1}{12}\\right)u + o(u) = \\frac{u}{6} + o(u)$. Suy ra $L = \\lim_{u \\to 0} \\frac{u}{\\frac{u}{6} + o(u)} = 6$.\nĐáp số: a) $\\ln x$; b) $6$.","final_answer":"a) $\\ln x$; b) $6$.","topic":"Giới hạn dãy số và giới hạn hàm hai biến","verify_type":"limit","source_problem":"Tính giới hạn:\na) $\\lim_{n \\to \\infty} n^2 \\left( \\sqrt[n]{x} - \\sqrt[n+1]{x} \\right), \\; x > 0$.\nb) $\\lim_{(x,y) \\to (0,0)} \\dfrac{xy}{\\sqrt{xy+4} - \\sqrt[3]{xy+8}}$.","rubric":[{"criterion_id":"r1","description":"Ý a: Đặt nhân tử chung $x^{1/(n+1)}$ và chuyển về dạng $e^u - 1$ — Tách đúng $x^{1/(n+1)}(e^{\\ln x / (n(n+1))} - 1)$","max_score":0.27},{"criterion_id":"r2","description":"Ý a: Tính giới hạn bằng VCB tương đương và kết luận $\\ln x$ — Chỉ ra $n^2/(n(n+1)) \\to 1$, $x^{1/(n+1)} \\to 1$, kết quả $\\ln x$","max_score":0.23},{"criterion_id":"r3","description":"Ý b: Đặt ẩn phụ $u = xy \\to 0$ và tách hằng số $2$ (hoặc khai triển Maclaurin) — Đưa về giới hạn một biến $u \\to 0$ và tách $(\\sqrt{u+4}-2) - (\\sqrt[3]{u+8}-2)$","max_score":0.27},{"criterion_id":"r4","description":"Ý b: Tính đúng hệ số bậc nhất $\\frac{1}{4} - \\frac{1}{12} = \\frac{1}{6}$ và kết luận $6$ — Kết quả chính xác bằng $6$","max_score":0.23}]}'::jsonb,
        '{"a":"log(x)","b":"6"}',
        '[{"step_id":"r1","step":"Ý a: Đặt nhân tử chung $x^{1/(n+1)}$ và chuyển về dạng $e^u - 1$","description":"Ý a: Đặt nhân tử chung $x^{1/(n+1)}$ và chuyển về dạng $e^u - 1$ — Tách đúng $x^{1/(n+1)}(e^{\\ln x / (n(n+1))} - 1)$","points":0.4,"check_point":"Tách đúng $x^{1/(n+1)}(e^{\\ln x / (n(n+1))} - 1)$"},{"step_id":"r2","step":"Ý a: Tính giới hạn bằng VCB tương đương và kết luận $\\ln x$","description":"Ý a: Tính giới hạn bằng VCB tương đương và kết luận $\\ln x$ — Chỉ ra $n^2/(n(n+1)) \\to 1$, $x^{1/(n+1)} \\to 1$, kết quả $\\ln x$","points":0.35,"check_point":"Chỉ ra $n^2/(n(n+1)) \\to 1$, $x^{1/(n+1)} \\to 1$, kết quả $\\ln x$"},{"step_id":"r3","step":"Ý b: Đặt ẩn phụ $u = xy \\to 0$ và tách hằng số $2$ (hoặc khai triển Maclaurin)","description":"Ý b: Đặt ẩn phụ $u = xy \\to 0$ và tách hằng số $2$ (hoặc khai triển Maclaurin) — Đưa về giới hạn một biến $u \\to 0$ và tách $(\\sqrt{u+4}-2) - (\\sqrt[3]{u+8}-2)$","points":0.4,"check_point":"Đưa về giới hạn một biến $u \\to 0$ và tách $(\\sqrt{u+4}-2) - (\\sqrt[3]{u+8}-2)$"},{"step_id":"r4","step":"Ý b: Tính đúng hệ số bậc nhất $\\frac{1}{4} - \\frac{1}{12} = \\frac{1}{6}$ và kết luận $6$","description":"Ý b: Tính đúng hệ số bậc nhất $\\frac{1}{4} - \\frac{1}{12} = \\frac{1}{6}$ và kết luận $6$ — Kết quả chính xác bằng $6$","points":0.35,"check_point":"Kết quả chính xác bằng $6$"}]'::jsonb,
        '[{"question":"Ở ý a, vì sao điều kiện $x > 0$ là bắt buộc? Nếu $x = 1$ thì phép chia cho $\\ln x$ có vấn đề gì không?","expected_key_points":["Cần $x > 0$ để căn bậc chẵn $\\sqrt[n]{x}$ xác định với mọi $n$ và $\\ln x$ có nghĩa","Nếu $x = 1$, biểu thức bằng $0$ với mọi $n$ nên giới hạn là $0 = \\ln 1$ (không được chia cho $\\ln 1 = 0$, cần xét riêng hoặc dùng trực tiếp khai triển $e^u - 1 = u + o(u)$)"]},{"question":"Ở ý b, vì sao có thể quy giới hạn hàm hai biến $(x,y) \\to (0,0)$ về giới hạn một biến $u = xy \\to 0$? Nếu dùng nhân liên hợp trực tiếp cần tách thêm bớt hằng số nào?","expected_key_points":["Hàm hợp $g(u(x,y))$ với $u(x,y) = xy \\to 0$ khi $(x,y) \\to (0,0)$ (và $u \\neq 0$ trên miền xác định của phân thức)","Tách thêm bớt $2$ vì $\\sqrt{4} = \\sqrt[3]{8} = 2$: $(\\sqrt{u+4} - 2) - (\\sqrt[3]{u+8} - 2)$ rồi nhân liên hợp bậc 2 và bậc 3"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'd07157ef-de9b-57be-849b-267876925676'::uuid, 'GT1-FINAL-SAMI-Q02', 2, 'written',
        'Tính giới hạn của tổng có tham số bằng định nghĩa tích phân xác định',
        'Tính giới hạn của tổng sau:
$$I = \lim_{n \to \infty} n \left[ \frac{1}{n^2} + \frac{1}{(n+1)(n+2m)} + \frac{1}{(n+2)(n+4m)} + \dots + \frac{1}{2n^2(1+2m)} \right]$$
với $m$ là tham số, $m \ge 0, \; m \neq \frac{1}{2}$.',
        'I = \lim_{n \to \infty} n \sum_{k=0}^{n} \frac{1}{(n+k)(n+2mk)}, \quad m \ge 0, \; m \neq \frac{1}{2}',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'd07157ef-de9b-57be-849b-267876925676'::uuid, null,
        '{"solution":"Nhận xét số hạng tổng quát ứng với $k = 0, 1, \\dots, n$ là $\\frac{n}{(n+k)(n+2mk)}$ (kiểm tra $k=0$ cho $\\frac{n}{n^2} = \\frac{1}{n}$ và $k=n$ cho $\\frac{n}{2n \\cdot n(1+2m)} = \\frac{n}{2n^2(1+2m)}$).\nViết lại tổng dưới dạng tổng Riemann trên đoạn $[0, 1]$: $I = \\lim_{n \\to \\infty} \\frac{1}{n} \\sum_{k=0}^{n} \\frac{1}{\\left(1 + \\frac{k}{n}\\right)\\left(1 + 2m \\frac{k}{n}\\right)} = \\lim_{n \\to \\infty} \\left[ \\frac{1}{n} + \\frac{1}{n} \\sum_{k=1}^{n} \\frac{1}{\\left(1 + \\frac{k}{n}\\right)\\left(1 + 2m \\frac{k}{n}\\right)} \\right]$.\nVì $f(x) = \\frac{1}{(1+x)(1+2mx)}$ liên tục trên $[0, 1]$ (do $m \\ge 0$ nên $1 + 2mx \\ge 1 > 0$) và $\\frac{1}{n} \\to 0$, ta có $I = \\int_0^1 \\frac{dx}{(1+x)(1+2mx)}$.\nDo $m \\neq \\frac{1}{2}$, tách phân thức hữu tỉ: $\\frac{1}{(1+x)(1+2mx)} = \\frac{1}{1-2m} \\left( \\frac{1}{1+x} - \\frac{2m}{1+2mx} \\right)$.\nTính tích phân: $I = \\frac{1}{1-2m} \\Big[ \\ln(1+x) - \\ln(1+2mx) \\Big]_0^1 = \\frac{1}{1-2m} \\ln\\left(\\frac{2}{1+2m}\\right) = \\frac{1}{2m-1} \\ln\\left(m + \\frac{1}{2}\\right)$. (Kiểm tra $m = 0$: $\\int_0^1 \\frac{dx}{1+x} = \\ln 2$, khớp công thức).\nĐáp số: $I = \\dfrac{1}{1-2m} \\ln\\left(\\dfrac{2}{1+2m}\\right)$ (tương đương $\\dfrac{\\ln(m + 1/2)}{2m-1}$).","final_answer":"$I = \\dfrac{1}{1-2m} \\ln\\left(\\dfrac{2}{1+2m}\\right)$ (tương đương $\\dfrac{\\ln(m + 1/2)}{2m-1}$).","topic":"Giới hạn tổng tích phân Riemann","verify_type":"integral","source_problem":"Tính giới hạn của tổng sau:\n$$I = \\lim_{n \\to \\infty} n \\left[ \\frac{1}{n^2} + \\frac{1}{(n+1)(n+2m)} + \\frac{1}{(n+2)(n+4m)} + \\dots + \\frac{1}{2n^2(1+2m)} \\right]$$\nvới $m$ là tham số, $m \\ge 0, \\; m \\neq \\frac{1}{2}$.","rubric":[{"criterion_id":"r1","description":"Nhận diện số hạng tổng quát và đưa về tổng tích phân Riemann trên $[0, 1]$ — Viết đúng $I = \\int_0^1 \\frac{dx}{(1+x)(1+2mx)}$ và xử lý số hạng đầu $k=0$ ($\\frac{1}{n} \\to 0$)","max_score":0.4},{"criterion_id":"r2","description":"Phân tích phân thức hữu tỉ với điều kiện $m \\neq 1/2$ — Tách đúng $\\frac{1}{1-2m}\\left(\\frac{1}{1+x} - \\frac{2m}{1+2mx}\\right)$","max_score":0.3},{"criterion_id":"r3","description":"Tính nguyên hàm, thay cận và rút gọn kết quả cuối — Thu được $\\frac{1}{1-2m}\\ln\\frac{2}{1+2m}$ (kiểm tra được cả $m=0$)","max_score":0.3}]}'::jsonb,
        'log(m + Rational(1, 2)) / (2*m - 1)',
        '[{"step_id":"r1","step":"Nhận diện số hạng tổng quát và đưa về tổng tích phân Riemann trên $[0, 1]$","description":"Nhận diện số hạng tổng quát và đưa về tổng tích phân Riemann trên $[0, 1]$ — Viết đúng $I = \\int_0^1 \\frac{dx}{(1+x)(1+2mx)}$ và xử lý số hạng đầu $k=0$ ($\\frac{1}{n} \\to 0$)","points":0.4,"check_point":"Viết đúng $I = \\int_0^1 \\frac{dx}{(1+x)(1+2mx)}$ và xử lý số hạng đầu $k=0$ ($\\frac{1}{n} \\to 0$)"},{"step_id":"r2","step":"Phân tích phân thức hữu tỉ với điều kiện $m \\neq 1/2$","description":"Phân tích phân thức hữu tỉ với điều kiện $m \\neq 1/2$ — Tách đúng $\\frac{1}{1-2m}\\left(\\frac{1}{1+x} - \\frac{2m}{1+2mx}\\right)$","points":0.3,"check_point":"Tách đúng $\\frac{1}{1-2m}\\left(\\frac{1}{1+x} - \\frac{2m}{1+2mx}\\right)$"},{"step_id":"r3","step":"Tính nguyên hàm, thay cận và rút gọn kết quả cuối","description":"Tính nguyên hàm, thay cận và rút gọn kết quả cuối — Thu được $\\frac{1}{1-2m}\\ln\\frac{2}{1+2m}$ (kiểm tra được cả $m=0$)","points":0.3,"check_point":"Thu được $\\frac{1}{1-2m}\\ln\\frac{2}{1+2m}$ (kiểm tra được cả $m=0$)"}]'::jsonb,
        '[{"question":"Tổng trong đề có $n+1$ số hạng (từ $k=0$ đến $k=n$) thay vì $n$ số hạng; vì sao điều này không làm thay đổi giá trị tích phân Riemann?","expected_key_points":["Số hạng thừa tại $k = 0$ là $\\frac{n}{n^2} = \\frac{1}{n} \\to 0$ khi $n \\to \\infty$","Do đó tổng từ $k=0$ đến $n$ và tổng từ $k=1$ đến $n$ có cùng giới hạn là $\\int_0^1 f(x)\\,dx$"]},{"question":"Nếu $m = \\frac{1}{2}$ thì điều gì xảy ra với công thức kết quả và tích phân thực tế bằng bao nhiêu?","expected_key_points":["Công thức có dạng vô định $0/0$ tại $m = 1/2$","Khi $m = 1/2$, tích phân trở thành $\\int_0^1 \\frac{dx}{(1+x)^2} = \\left[-\\frac{1}{1+x}\\right]_0^1 = \\frac{1}{2}$, cũng đúng bằng giới hạn của công thức khi $m \\to 1/2$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '0c7f03fe-3602-5a93-a4e3-8895fab34e02'::uuid, 'GT1-FINAL-SAMI-Q03', 3, 'written',
        'Tính tích phân xác định bằng phép đổi biến góc nửa t = tan(x/2)',
        'Tính: $$I = \int_0^{\frac{\pi}{2}} \frac{dx}{1 + \sin x + \cos x}$$',
        '\int_0^{\frac{\pi}{2}} \frac{dx}{1 + \sin x + \cos x}',
        null,
        1.5
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '0c7f03fe-3602-5a93-a4e3-8895fab34e02'::uuid, null,
        '{"solution":"Đặt $t = \\tan\\frac{x}{2}$. Khi $x = 0 \\Rightarrow t = 0$; khi $x = \\frac{\\pi}{2} \\Rightarrow t = 1$.\nÁp dụng công thức vạn năng: $dx = \\frac{2\\,dt}{1+t^2}$, $\\sin x = \\frac{2t}{1+t^2}$, $\\cos x = \\frac{1-t^2}{1+t^2}$.\nTính mẫu số: $1 + \\sin x + \\cos x = 1 + \\frac{2t}{1+t^2} + \\frac{1-t^2}{1+t^2} = \\frac{1+t^2 + 2t + 1 - t^2}{1+t^2} = \\frac{2(1+t)}{1+t^2}$.\nThay vào tích phân: $I = \\int_0^1 \\frac{\\frac{2\\,dt}{1+t^2}}{\\frac{2(1+t)}{1+t^2}} = \\int_0^1 \\frac{dt}{1+t} = \\Big[ \\ln(1+t) \\Big]_0^1 = \\ln 2 - \\ln 1 = \\ln 2$.\nĐáp số: $I = \\ln 2$.","final_answer":"$I = \\ln 2$.","topic":"Tích phân xác định hàm hữu tỉ lượng giác","verify_type":"integral","source_problem":"Tính: $$I = \\int_0^{\\frac{\\pi}{2}} \\frac{dx}{1 + \\sin x + \\cos x}$$","rubric":[{"criterion_id":"r1","description":"Đặt phép đổi biến $t = \\tan(x/2)$ và đổi cận chính xác $0 \\to 0, \\pi/2 \\to 1$ — Đổi cận đúng và nêu đúng $dx = \\frac{2dt}{1+t^2}$","max_score":0.33},{"criterion_id":"r2","description":"Biểu diễn $\\sin x, \\cos x$ theo $t$ và rút gọn hàm dưới dấu tích phân về $\\frac{1}{1+t}$ — Rút gọn chính xác thành $\\int_0^1 \\frac{dt}{1+t}$","max_score":0.4},{"criterion_id":"r3","description":"Tính nguyên hàm và kết luận $\\ln 2$ — Kết quả cuối cùng $\\ln 2$","max_score":0.27}]}'::jsonb,
        'log(2)',
        '[{"step_id":"r1","step":"Đặt phép đổi biến $t = \\tan(x/2)$ và đổi cận chính xác $0 \\to 0, \\pi/2 \\to 1$","description":"Đặt phép đổi biến $t = \\tan(x/2)$ và đổi cận chính xác $0 \\to 0, \\pi/2 \\to 1$ — Đổi cận đúng và nêu đúng $dx = \\frac{2dt}{1+t^2}$","points":0.5,"check_point":"Đổi cận đúng và nêu đúng $dx = \\frac{2dt}{1+t^2}$"},{"step_id":"r2","step":"Biểu diễn $\\sin x, \\cos x$ theo $t$ và rút gọn hàm dưới dấu tích phân về $\\frac{1}{1+t}$","description":"Biểu diễn $\\sin x, \\cos x$ theo $t$ và rút gọn hàm dưới dấu tích phân về $\\frac{1}{1+t}$ — Rút gọn chính xác thành $\\int_0^1 \\frac{dt}{1+t}$","points":0.6,"check_point":"Rút gọn chính xác thành $\\int_0^1 \\frac{dt}{1+t}$"},{"step_id":"r3","step":"Tính nguyên hàm và kết luận $\\ln 2$","description":"Tính nguyên hàm và kết luận $\\ln 2$ — Kết quả cuối cùng $\\ln 2$","points":0.4,"check_point":"Kết quả cuối cùng $\\ln 2$"}]'::jsonb,
        '[{"question":"Phép đổi biến $t = \\tan(x/2)$ có bị gián đoạn trên đoạn $[0, \\pi/2]$ không? Nếu cận trên là $\\pi$ thì sao?","expected_key_points":["Trên $[0, \\pi/2]$ thì $x/2 \\in [0, \\pi/4]$, hàm $\\tan(x/2)$ khả vi liên tục nên đổi biến hoàn toàn hợp lệ","Nếu cận trên là $\\pi$, $\\tan(x/2) \\to +\\infty$ tại $x = \\pi$ nên phải viết thành tích phân suy rộng $\\int_0^{+\\infty} \\frac{dt}{1+t}$ (và tích phân đó phân kỳ vì mẫu bằng $0$ tại $x = \\pi$)"]},{"question":"Có thể tính tích phân này mà không dùng công thức góc nửa $t = \\tan(x/2)$ bằng cách nào?","expected_key_points":["Viết $1 + \\cos x = 2\\cos^2(x/2)$ và $\\sin x = 2\\sin(x/2)\\cos(x/2)$","Chia tử và mẫu cho $\\cos^2(x/2)$ thu được $\\frac{d(\\tan(x/2))}{1 + \\tan(x/2)}$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '96147924-4e32-5b30-8fca-e90525a26eac'::uuid, 'GT1-FINAL-SAMI-Q04', 4, 'written',
        'Tính thể tích khối tròn xoay (hình xuyến) khi quay hình tròn quanh trục Oy',
        'Tính thể tích vật thể khi quay hình giới hạn bởi đồ thị $(x-2)^2 + y^2 = 1$ quanh trục $Oy$.',
        'V = \pi \int_{-1}^{1} \left( x_{\text{phải}}(y)^2 - x_{\text{trái}}(y)^2 \right) dy, \quad (x-2)^2 + y^2 \le 1',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '96147924-4e32-5b30-8fca-e90525a26eac'::uuid, null,
        '{"solution":"Hình phẳng là hình tròn tâm $I(2, 0)$, bán kính $r = 1$, nằm hoàn toàn về bên phải trục $Oy$ ($x \\in [1, 3], \\; y \\in [-1, 1]$).\nTừ phương trình $(x-2)^2 + y^2 = 1$, với mỗi $y \\in [-1, 1]$ ta giải được hai nhánh biên theo $x$: $x_2(y) = 2 + \\sqrt{1 - y^2}$ (biên phải) và $x_1(y) = 2 - \\sqrt{1 - y^2}$ (biên trái).\nÁp dụng công thức thể tích vật thể tròn xoay quanh trục $Oy$ (phương pháp vòng đệm): $V = \\pi \\int_{-1}^{1} \\left( x_2(y)^2 - x_1(y)^2 \\right) dy$.\nTính hiệu bình phương: $x_2^2 - x_1^2 = (x_2 - x_1)(x_2 + x_1) = \\left(2\\sqrt{1-y^2}\\right) \\cdot 4 = 8\\sqrt{1-y^2}$.\nDo đó $V = 8\\pi \\int_{-1}^{1} \\sqrt{1-y^2}\\,dy = 8\\pi \\cdot \\frac{\\pi \\cdot 1^2}{2} = 4\\pi^2$. (Có thể đặt $y = \\sin t, t \\in [-\\pi/2, \\pi/2]$ để tính $\\int_{-1}^1 \\sqrt{1-y^2}\\,dy = \\frac{\\pi}{2}$).\nĐáp số: $V = 4\\pi^2$.","final_answer":"$V = 4\\pi^2$.","topic":"Ứng dụng tích phân — Thể tích vật thể tròn xoay","verify_type":"integral","source_problem":"Tính thể tích vật thể khi quay hình giới hạn bởi đồ thị $(x-2)^2 + y^2 = 1$ quanh trục $Oy$.","rubric":[{"criterion_id":"r1","description":"Tách đúng hai nhánh biên $x = 2 \\pm \\sqrt{1-y^2}$ với $y \\in [-1, 1]$ và thiết lập công thức thể tích quanh $Oy$ — $V = \\pi \\int_{-1}^{1} [(2+\\sqrt{1-y^2})^2 - (2-\\sqrt{1-y^2})^2]\\,dy$ (hoặc ống trụ $2\\pi \\int_1^3 x \\cdot 2\\sqrt{1-(x-2)^2}\\,dx$)","max_score":0.4},{"criterion_id":"r2","description":"Rút gọn biểu thức dưới dấu tích phân về $8\\pi \\int_{-1}^1 \\sqrt{1-y^2}\\,dy$ — Đơn giản hóa chính xác $(2+\\sqrt{1-y^2})^2 - (2-\\sqrt{1-y^2})^2 = 8\\sqrt{1-y^2}$","max_score":0.3},{"criterion_id":"r3","description":"Tính tích phân $\\int_{-1}^1 \\sqrt{1-y^2}\\,dy = \\frac{\\pi}{2}$ và kết luận $V = 4\\pi^2$ — Kết quả $4\\pi^2$","max_score":0.3}]}'::jsonb,
        '4*pi**2',
        '[{"step_id":"r1","step":"Tách đúng hai nhánh biên $x = 2 \\pm \\sqrt{1-y^2}$ với $y \\in [-1, 1]$ và thiết lập công thức thể tích quanh $Oy$","description":"Tách đúng hai nhánh biên $x = 2 \\pm \\sqrt{1-y^2}$ với $y \\in [-1, 1]$ và thiết lập công thức thể tích quanh $Oy$ — $V = \\pi \\int_{-1}^{1} [(2+\\sqrt{1-y^2})^2 - (2-\\sqrt{1-y^2})^2]\\,dy$ (hoặc ống trụ $2\\pi \\int_1^3 x \\cdot 2\\sqrt{1-(x-2)^2}\\,dx$)","points":0.4,"check_point":"$V = \\pi \\int_{-1}^{1} [(2+\\sqrt{1-y^2})^2 - (2-\\sqrt{1-y^2})^2]\\,dy$ (hoặc ống trụ $2\\pi \\int_1^3 x \\cdot 2\\sqrt{1-(x-2)^2}\\,dx$)"},{"step_id":"r2","step":"Rút gọn biểu thức dưới dấu tích phân về $8\\pi \\int_{-1}^1 \\sqrt{1-y^2}\\,dy$","description":"Rút gọn biểu thức dưới dấu tích phân về $8\\pi \\int_{-1}^1 \\sqrt{1-y^2}\\,dy$ — Đơn giản hóa chính xác $(2+\\sqrt{1-y^2})^2 - (2-\\sqrt{1-y^2})^2 = 8\\sqrt{1-y^2}$","points":0.3,"check_point":"Đơn giản hóa chính xác $(2+\\sqrt{1-y^2})^2 - (2-\\sqrt{1-y^2})^2 = 8\\sqrt{1-y^2}$"},{"step_id":"r3","step":"Tính tích phân $\\int_{-1}^1 \\sqrt{1-y^2}\\,dy = \\frac{\\pi}{2}$ và kết luận $V = 4\\pi^2$","description":"Tính tích phân $\\int_{-1}^1 \\sqrt{1-y^2}\\,dy = \\frac{\\pi}{2}$ và kết luận $V = 4\\pi^2$ — Kết quả $4\\pi^2$","points":0.3,"check_point":"Kết quả $4\\pi^2$"}]'::jsonb,
        '[{"question":"Vì sao khi quay quanh trục $Oy$ phải tính $\\pi\\int (x_2^2 - x_1^2)\\,dy$ chứ không phải $\\pi\\int (x_2 - x_1)^2\\,dy$?","expected_key_points":["Mỗi lát cắt vuông góc trục $Oy$ là một hình vành khăn có diện tích $\\pi R_{\\text{ngoài}}^2 - \\pi R_{\\text{trong}}^2 = \\pi(x_2^2 - x_1^2)$","Dùng $(x_2 - x_1)^2$ là sai hình học vì tương ứng với bán kính hình tròn chứ không phải hiệu diện tích hai hình tròn đồng tâm"]},{"question":"Hãy kiểm tra lại kết quả $4\\pi^2$ bằng phương pháp ống trụ (shell method) hoặc định lý Pappus–Guldinus.","expected_key_points":["Định lý Pappus: $V = (\\text{diện tích hình tròn}) \\times (\\text{chu vi quỹ đạo trọng tâm}) = (\\pi \\cdot 1^2) \\cdot (2\\pi \\cdot 2) = 4\\pi^2$","Ống trụ: $V = 2\\pi \\int_1^3 x \\cdot 2\\sqrt{1-(x-2)^2}\\,dx$, đặt $u = x - 2$ cho $4\\pi \\int_{-1}^1 (u+2)\\sqrt{1-u^2}\\,du = 8\\pi \\cdot \\frac{\\pi}{2} = 4\\pi^2$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '1b37611d-d001-5e86-bd39-8c9f8eda4f33'::uuid, 'GT1-FINAL-SAMI-Q05', 5, 'written',
        'Xét sự hội tụ của tích phân suy rộng với tích các căn thức bậc cao',
        'Xét tính hội tụ, phân kỳ:
$$I = \int_1^{+\infty} \frac{x\,dx}{\sqrt{2+x} \cdot \sqrt[3]{3+x^2} \cdot \sqrt[4]{4+x^3} \cdot \sqrt[5]{5+x^4}}$$',
        '\int_1^{+\infty} \frac{x\,dx}{\sqrt{2+x} \cdot \sqrt[3]{3+x^2} \cdot \sqrt[4]{4+x^3} \cdot \sqrt[5]{5+x^4}}',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '1b37611d-d001-5e86-bd39-8c9f8eda4f33'::uuid, null,
        '{"solution":"Đặt $f(x) = \\frac{x}{\\sqrt{2+x} \\cdot \\sqrt[3]{3+x^2} \\cdot \\sqrt[4]{4+x^3} \\cdot \\sqrt[5]{5+x^4}}$. Trên $[1, +\\infty)$, hàm $f(x)$ liên tục và dương, tích phân chỉ có một điểm bất thường là $+\\infty$.\nXét bậc tiệm cận của $f(x)$ khi $x \\to +\\infty$: $\\sqrt{2+x} \\sim x^{1/2}$, $\\sqrt[3]{3+x^2} \\sim x^{2/3}$, $\\sqrt[4]{4+x^3} \\sim x^{3/4}$, $\\sqrt[5]{5+x^4} \\sim x^{4/5}$.\nTổng số mũ ở mẫu số là $\\frac{1}{2} + \\frac{2}{3} + \\frac{3}{4} + \\frac{4}{5} = \\frac{30 + 40 + 45 + 48}{60} = \\frac{163}{60}$.\nDo đó khi $x \\to +\\infty$: $f(x) \\sim \\frac{x}{x^{163/60}} = \\frac{1}{x^{103/60}}$ (tức $\\lim_{x \\to +\\infty} \\frac{f(x)}{x^{-103/60}} = 1$).\nVì tích phân Riemann $\\int_1^{+\\infty} \\frac{dx}{x^{103/60}}$ hội tụ (do $\\alpha = \\frac{103}{60} > 1$), theo tiêu chuẩn so sánh dạng giới hạn, tích phân $I$ hội tụ.\nĐáp số: Tích phân đã cho **hội tụ** (do hàm dưới dấu tích phân tương đương $\\dfrac{1}{x^{103/60}}$ khi $x \\to +\\infty$ với $\\alpha = \\dfrac{103}{60} > 1$).","final_answer":"Tích phân đã cho **hội tụ** (do hàm dưới dấu tích phân tương đương $\\dfrac{1}{x^{103/60}}$ khi $x \\to +\\infty$ với $\\alpha = \\dfrac{103}{60} > 1$).","topic":"Tích phân suy rộng loại 1 — Tiêu chuẩn so sánh","verify_type":"condition","source_problem":"Xét tính hội tụ, phân kỳ:\n$$I = \\int_1^{+\\infty} \\frac{x\\,dx}{\\sqrt{2+x} \\cdot \\sqrt[3]{3+x^2} \\cdot \\sqrt[4]{4+x^3} \\cdot \\sqrt[5]{5+x^4}}$$","rubric":[{"criterion_id":"r1","description":"Kiểm tra điều kiện hàm dương, liên tục trên $[1, +\\infty)$ và chỉ rõ điểm bất thường duy nhất là $+\\infty$ — $f(x) > 0$ trên $[1, +\\infty)$ để áp dụng tiêu chuẩn so sánh","max_score":0.2},{"criterion_id":"r2","description":"Tìm đúng vô cùng bé tương đương của $f(x)$ khi $x \\to +\\infty$ — Tính đúng $\\frac{1}{2}+\\frac{2}{3}+\\frac{3}{4}+\\frac{4}{5}-1 = \\frac{103}{60}$","max_score":0.5},{"criterion_id":"r3","description":"Áp dụng tiêu chuẩn so sánh với $\\int_1^{+\\infty} \\frac{dx}{x^{\\alpha}}$ và kết luận hội tụ — Chỉ rõ $\\alpha = \\frac{103}{60} > 1$ nên tích phân hội tụ","max_score":0.3}]}'::jsonb,
        '{"converges":true,"asymptotic_alpha":"Rational(103, 60)"}',
        '[{"step_id":"r1","step":"Kiểm tra điều kiện hàm dương, liên tục trên $[1, +\\infty)$ và chỉ rõ điểm bất thường duy nhất là $+\\infty$","description":"Kiểm tra điều kiện hàm dương, liên tục trên $[1, +\\infty)$ và chỉ rõ điểm bất thường duy nhất là $+\\infty$ — $f(x) > 0$ trên $[1, +\\infty)$ để áp dụng tiêu chuẩn so sánh","points":0.2,"check_point":"$f(x) > 0$ trên $[1, +\\infty)$ để áp dụng tiêu chuẩn so sánh"},{"step_id":"r2","step":"Tìm đúng vô cùng bé tương đương của $f(x)$ khi $x \\to +\\infty$","description":"Tìm đúng vô cùng bé tương đương của $f(x)$ khi $x \\to +\\infty$ — Tính đúng $\\frac{1}{2}+\\frac{2}{3}+\\frac{3}{4}+\\frac{4}{5}-1 = \\frac{103}{60}$","points":0.5,"check_point":"Tính đúng $\\frac{1}{2}+\\frac{2}{3}+\\frac{3}{4}+\\frac{4}{5}-1 = \\frac{103}{60}$"},{"step_id":"r3","step":"Áp dụng tiêu chuẩn so sánh với $\\int_1^{+\\infty} \\frac{dx}{x^{\\alpha}}$ và kết luận hội tụ","description":"Áp dụng tiêu chuẩn so sánh với $\\int_1^{+\\infty} \\frac{dx}{x^{\\alpha}}$ và kết luận hội tụ — Chỉ rõ $\\alpha = \\frac{103}{60} > 1$ nên tích phân hội tụ","points":0.3,"check_point":"Chỉ rõ $\\alpha = \\frac{103}{60} > 1$ nên tích phân hội tụ"}]'::jsonb,
        '[{"question":"Vì sao phải kiểm tra $f(x) > 0$ trước khi dùng tiêu chuẩn so sánh dạng tương đương?","expected_key_points":["Tiêu chuẩn so sánh dạng giới hạn chỉ áp dụng cho hàm không âm (cùng dấu) trên miền lấy tích phân","Nếu hàm đổi dấu thì $\\lim f/g = 1$ ở vô cùng cần thận trọng ở vùng hữu hạn hoặc phải xét hội tụ tuyệt đối"]},{"question":"Nếu đổi tử số thành $x^2\\,dx$ thì tích phân hội tụ hay phân kỳ? Vì sao?","expected_key_points":["Khi tử là $x^2$, hàm tương đương $\\frac{x^2}{x^{163/60}} = \\frac{1}{x^{43/60}}$","Vì $\\alpha = \\frac{43}{60} < 1$ nên tích phân phân kỳ"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '946d653c-8586-5b24-94cc-9b4dafcd7b10'::uuid, 'GT1-FINAL-SAMI-Q06', 6, 'written',
        'Tính vi phân cấp 1 và cấp 2 của hàm ẩn z = z(x, y)',
        'Tính vi phân cấp 1 và cấp 2 của hàm số ẩn $z = z(x, y)$ xác định bởi phương trình:
$$\frac{x}{z} = \ln \frac{z}{y} + 10$$',
        '\frac{x}{z} = \ln \frac{z}{y} + 10 \quad \text{(tìm } dz, \; d^2 z \text{ với } z = z(x,y)\text{)}',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '946d653c-8586-5b24-94cc-9b4dafcd7b10'::uuid, null,
        '{"solution":"Điều kiện xác định: $z/y > 0$ và $z \\neq 0, y \\neq 0$, và $x + z \\neq 0$. Viết phương trình lại dưới dạng $\\frac{x}{z} - \\ln|z| + \\ln|y| = 10$.\nLấy vi phân toàn phần cấp 1 hai vế (với $x, y$ là hai biến độc lập nên $d^2 x = d^2 y = 0$): $\\frac{z\\,dx - x\\,dz}{z^2} - \\frac{dz}{z} + \\frac{dy}{y} = 0$.\nNhân hai vế với $z^2$ và gom theo $dz$: $z\\,dx - (x + z)\\,dz + \\frac{z^2}{y}\\,dy = 0 \\Rightarrow dz = \\frac{z}{x+z}\\,dx + \\frac{z^2}{y(x+z)}\\,dy$.\nTừ đây suy ra các đạo hàm riêng cấp 1: $z''_x = \\frac{z}{x+z}$ và $z''_y = \\frac{z^2}{y(x+z)}$.\nTính các đạo hàm riêng cấp 2 (hoặc lấy vi phân trực tiếp của $dz$):\n• $z''''_{xx} = \\frac{z''_x(x+z) - z(1+z''_x)}{(x+z)^2} = \\frac{z - z\\left(1 + \\frac{z}{x+z}\\right)}{(x+z)^2} = -\\frac{z^2}{(x+z)^3}$.\n• $z''''_{xy} = \\frac{z''_y(x+z) - z z''_y}{(x+z)^2} = \\frac{x z''_y}{(x+z)^2} = \\frac{x z^2}{y(x+z)^3}$.\n• $z''''_{yy} = \\frac{2z z''_y \\cdot y(x+z) - z^2(x+z + y z''_y)}{y^2(x+z)^2} = \\frac{2z^3 - z^2\\left(x+z + \\frac{z^2}{x+z}\\right)}{y^2(x+z)^2} = -\\frac{x^2 z^2}{y^2(x+z)^3}$.\nKết luận vi phân cấp 2: $d^2 z = z''''_{xx}\\,dx^2 + 2 z''''_{xy}\\,dx\\,dy + z''''_{yy}\\,dy^2 = -\\frac{z^2}{(x+z)^3}\\,dx^2 + \\frac{2x z^2}{y(x+z)^3}\\,dx\\,dy - \\frac{x^2 z^2}{y^2(x+z)^3}\\,dy^2 = -\\frac{z^2}{(x+z)^3}\\left(dx - \\frac{x}{y}\\,dy\\right)^2$.\nĐáp số: $dz = \\dfrac{z}{x+z}\\,dx + \\dfrac{z^2}{y(x+z)}\\,dy$; $d^2 z = -\\dfrac{z^2}{(x+z)^3}\\left(dx - \\dfrac{x}{y}\\,dy\\right)^2$.","final_answer":"$dz = \\dfrac{z}{x+z}\\,dx + \\dfrac{z^2}{y(x+z)}\\,dy$; $d^2 z = -\\dfrac{z^2}{(x+z)^3}\\left(dx - \\dfrac{x}{y}\\,dy\\right)^2$.","topic":"Vi phân cấp 1 và cấp 2 của hàm ẩn hai biến","verify_type":"derivative","source_problem":"Tính vi phân cấp 1 và cấp 2 của hàm số ẩn $z = z(x, y)$ xác định bởi phương trình:\n$$\\frac{x}{z} = \\ln \\frac{z}{y} + 10$$","rubric":[{"criterion_id":"r1","description":"Lấy vi phân hai vế phương trình hàm ẩn và giải đúng $dz$ — $dz = \\frac{z}{x+z}dx + \\frac{z^2}{y(x+z)}dy$","max_score":0.4},{"criterion_id":"r2","description":"Tính đúng ba đạo hàm riêng cấp 2 $z''''_{xx}, z''''_{xy}, z''''_{yy}$ (thay thế đúng $z''_x, z''_y$) — $z''''_{xx} = \\frac{-z^2}{(x+z)^3}, z''''_{xy} = \\frac{xz^2}{y(x+z)^3}, z''''_{yy} = \\frac{-x^2z^2}{y^2(x+z)^3}$","max_score":0.4},{"criterion_id":"r3","description":"Viết đúng biểu thức $d^2 z$ (có thể thu gọn dạng bình phương) — $d^2 z = -\\frac{z^2}{(x+z)^3}\\left(dx - \\frac{x}{y}dy\\right)^2$","max_score":0.2}]}'::jsonb,
        '{"z_x":"z/(x + z)","z_y":"z**2/(y*(x + z))","z_xx":"-z**2/(x + z)**3","z_xy":"x*z**2/(y*(x + z)**3)","z_yy":"-x**2*z**2/(y**2*(x + z)**3)","d2z":"-z**2/(x + z)**3 * (dx - x*dy/y)**2"}',
        '[{"step_id":"r1","step":"Lấy vi phân hai vế phương trình hàm ẩn và giải đúng $dz$","description":"Lấy vi phân hai vế phương trình hàm ẩn và giải đúng $dz$ — $dz = \\frac{z}{x+z}dx + \\frac{z^2}{y(x+z)}dy$","points":0.4,"check_point":"$dz = \\frac{z}{x+z}dx + \\frac{z^2}{y(x+z)}dy$"},{"step_id":"r2","step":"Tính đúng ba đạo hàm riêng cấp 2 $z''''_{xx}, z''''_{xy}, z''''_{yy}$ (thay thế đúng $z''_x, z''_y$)","description":"Tính đúng ba đạo hàm riêng cấp 2 $z''''_{xx}, z''''_{xy}, z''''_{yy}$ (thay thế đúng $z''_x, z''_y$) — $z''''_{xx} = \\frac{-z^2}{(x+z)^3}, z''''_{xy} = \\frac{xz^2}{y(x+z)^3}, z''''_{yy} = \\frac{-x^2z^2}{y^2(x+z)^3}$","points":0.4,"check_point":"$z''''_{xx} = \\frac{-z^2}{(x+z)^3}, z''''_{xy} = \\frac{xz^2}{y(x+z)^3}, z''''_{yy} = \\frac{-x^2z^2}{y^2(x+z)^3}$"},{"step_id":"r3","step":"Viết đúng biểu thức $d^2 z$ (có thể thu gọn dạng bình phương)","description":"Viết đúng biểu thức $d^2 z$ (có thể thu gọn dạng bình phương) — $d^2 z = -\\frac{z^2}{(x+z)^3}\\left(dx - \\frac{x}{y}dy\\right)^2$","points":0.2,"check_point":"$d^2 z = -\\frac{z^2}{(x+z)^3}\\left(dx - \\frac{x}{y}dy\\right)^2$"}]'::jsonb,
        '[{"question":"Khi tính $d^2 z$ bằng cách lấy vi phân trực tiếp từ đẳng thức $z\\,dx - (x+z)\\,dz + \\frac{z^2}{y}\\,dy = 0$, vì sao ta được đặt $d^2 x = 0, d^2 y = 0$ nhưng KHÔNG được đặt $d^2 z = 0$?","expected_key_points":["$x, y$ là hai biến độc lập nên vi phân cấp 2 của chúng đồng nhất bằng $0$","$z = z(x,y)$ là hàm phụ thuộc vào $x, y$ nên $d^2 z$ nói chung khác $0$ (tính bất biến vi phân không còn đúng cho cấp 2)"]},{"question":"Điều kiện $x + z \\neq 0$ xuất hiện ở đâu theo định lý hàm ẩn $F(x,y,z) = 0$?","expected_key_points":["Đặt $F(x,y,z) = \\frac{x}{z} - \\ln\\frac{z}{y} - 10$; ta có $F''_z = -\\frac{x}{z^2} - \\frac{1}{z} = -\\frac{x+z}{z^2}$","Định lý hàm ẩn yêu cầu $F''_z \\neq 0 \\iff x + z \\neq 0$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '23a81e35-ba25-5392-b76b-d91d355f8778'::uuid, 'GT1-FINAL-SAMI-Q07', 7, 'written',
        'Tính gần đúng giá trị hàm hai biến bằng vi phân toàn phần cấp 1',
        'Tính gần đúng: $$\arctan \frac{1,05}{0,99}$$',
        '\arctan \frac{1.05}{0.99}',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '23a81e35-ba25-5392-b76b-d91d355f8778'::uuid, null,
        '{"solution":"Xét hàm hai biến $f(x, y) = \\arctan\\frac{x}{y}$ xác định và khả vi liên tục trong lân cận điểm $(x_0, y_0) = (1, 1)$.\nChọn $x_0 = 1, y_0 = 1$ với số gia $\\Delta x = 0,05$ và $\\Delta y = -0,01$. Ta có $f(1, 1) = \\arctan 1 = \\frac{\\pi}{4}$.\nTính các đạo hàm riêng cấp 1: $f''_x(x, y) = \\frac{1}{1 + (x/y)^2} \\cdot \\frac{1}{y} = \\frac{y}{x^2 + y^2}$ và $f''_y(x, y) = \\frac{1}{1 + (x/y)^2} \\cdot \\left(-\\frac{x}{y^2}\\right) = -\\frac{x}{x^2 + y^2}$.\nTại $(1, 1)$: $f''_x(1, 1) = \\frac{1}{2}$ và $f''_y(1, 1) = -\\frac{1}{2}$.\nÁp dụng công thức xấp xỉ tuyến tính: $f(x_0 + \\Delta x, y_0 + \\Delta y) \\approx f(x_0, y_0) + f''_x(x_0, y_0)\\Delta x + f''_y(x_0, y_0)\\Delta y$.\nSuy ra $\\arctan\\frac{1,05}{0,99} \\approx \\frac{\\pi}{4} + \\frac{1}{2}(0,05) - \\frac{1}{2}(-0,01) = \\frac{\\pi}{4} + 0,03 \\approx 0,7854 + 0,03 = 0,8154$.\nĐáp số: $\\arctan\\dfrac{1,05}{0,99} \\approx \\dfrac{\\pi}{4} + 0,03 \\approx 0,8154$.","final_answer":"$\\arctan\\dfrac{1,05}{0,99} \\approx \\dfrac{\\pi}{4} + 0,03 \\approx 0,8154$.","topic":"Ứng dụng vi phân toàn phần tính gần đúng","verify_type":"derivative","source_problem":"Tính gần đúng: $$\\arctan \\frac{1,05}{0,99}$$","rubric":[{"criterion_id":"r1","description":"Chọn hàm $f(x,y) = \\arctan(x/y)$, điểm gốc $(1,1)$ và số gia $\\Delta x = 0,05, \\Delta y = -0,01$ — Xác định đúng $f(1,1) = \\pi/4$, $\\Delta x = 0,05$, $\\Delta y = -0,01$","max_score":0.3},{"criterion_id":"r2","description":"Tính đúng đạo hàm riêng $f''_x(1,1) = 1/2$ và $f''_y(1,1) = -1/2$ — Đúng dấu và giá trị cả hai đạo hàm riêng","max_score":0.4},{"criterion_id":"r3","description":"Thay vào công thức xấp xỉ vi phân và kết luận $\\frac{\\pi}{4} + 0,03 \\approx 0,8154$ — Thu được $\\frac{\\pi}{4} + 0,03$ (giá trị xấp xỉ $\\approx 0,8154$)","max_score":0.3}]}'::jsonb,
        'pi/4 + Rational(3, 100)',
        '[{"step_id":"r1","step":"Chọn hàm $f(x,y) = \\arctan(x/y)$, điểm gốc $(1,1)$ và số gia $\\Delta x = 0,05, \\Delta y = -0,01$","description":"Chọn hàm $f(x,y) = \\arctan(x/y)$, điểm gốc $(1,1)$ và số gia $\\Delta x = 0,05, \\Delta y = -0,01$ — Xác định đúng $f(1,1) = \\pi/4$, $\\Delta x = 0,05$, $\\Delta y = -0,01$","points":0.3,"check_point":"Xác định đúng $f(1,1) = \\pi/4$, $\\Delta x = 0,05$, $\\Delta y = -0,01$"},{"step_id":"r2","step":"Tính đúng đạo hàm riêng $f''_x(1,1) = 1/2$ và $f''_y(1,1) = -1/2$","description":"Tính đúng đạo hàm riêng $f''_x(1,1) = 1/2$ và $f''_y(1,1) = -1/2$ — Đúng dấu và giá trị cả hai đạo hàm riêng","points":0.4,"check_point":"Đúng dấu và giá trị cả hai đạo hàm riêng"},{"step_id":"r3","step":"Thay vào công thức xấp xỉ vi phân và kết luận $\\frac{\\pi}{4} + 0,03 \\approx 0,8154$","description":"Thay vào công thức xấp xỉ vi phân và kết luận $\\frac{\\pi}{4} + 0,03 \\approx 0,8154$ — Thu được $\\frac{\\pi}{4} + 0,03$ (giá trị xấp xỉ $\\approx 0,8154$)","points":0.3,"check_point":"Thu được $\\frac{\\pi}{4} + 0,03$ (giá trị xấp xỉ $\\approx 0,8154$)"}]'::jsonb,
        '[{"question":"Tại sao $\\Delta y = -0,01$ có dấu âm lại làm tăng giá trị xấp xỉ thêm $+0,005$ thay vì giảm?","expected_key_points":["Khi mẫu số $y$ giảm từ $1$ xuống $0,99$ thì phân số $x/y$ tăng lên, và $\\arctan$ là hàm đồng biến nên giá trị hàm tăng","Về mặt đại số, $f''_y(1,1) = -1/2 < 0$ nhân với $\\Delta y = -0,01 < 0$ cho tích dương $+0,005$"]},{"question":"Vì sao không nên để đơn vị độ ($45^\\circ + 0,03$) khi thay giá trị của $\\arctan 1$?","expected_key_points":["Công thức đạo hàm $(\\arctan u)'' = \\frac{u''}{1+u^2}$ chỉ đúng khi góc tính bằng radian","Do đó $f(1,1)$ phải viết là $\\frac{\\pi}{4} \\approx 0,7854$ radian, không được cộng $0,03$ vào $45^\\circ$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '7399139b-14bd-50be-b270-986d581b1fff'::uuid, 'GT1-FINAL-SAMI-Q08', 8, 'written',
        'Tìm GTLN, GTNN của u = x + y + z trên miền paraboloid x^2 + y^2 <= z <= 1',
        'Tìm giá trị nhỏ nhất và giá trị lớn nhất của hàm số sau:
$$u = x + y + z \quad \text{với } x^2 + y^2 \le z \le 1$$',
        '\min, \max \; u = x + y + z \quad \text{với } x^2 + y^2 \le z \le 1',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '7399139b-14bd-50be-b270-986d581b1fff'::uuid, null,
        '{"solution":"Miền $D = \\{(x,y,z) \\in \\mathbb{R}^3 \\mid x^2 + y^2 \\le z \\le 1\\}$ là miền đóng và bị chặn, hàm $u = x + y + z$ liên tục trên $D$ nên chắc chắn đạt GTLN và GTNN trên $D$.\nBước 1 — Trong miền mở $x^2 + y^2 < z < 1$: $\\nabla u = (1, 1, 1) \\neq (0, 0, 0)$ nên không có điểm dừng bên trong miền.\nBước 2 — Trên mặt phẳng đáy trên $S_1: z = 1, \\; x^2 + y^2 < 1$: hàm trở thành $u = x + y + 1$ có $u''_x = 1 \\neq 0$, không có điểm dừng trong đĩa mở.\nBước 3 — Trên mặt paraboloid mở $S_2: z = x^2 + y^2 < 1$: thay $z$ vào ta được $u(x,y) = x^2 + y^2 + x + y$. Giải hệ dừng $u''_x = 2x + 1 = 0, \\; u''_y = 2y + 1 = 0 \\iff x = y = -\\frac{1}{2}$. Khi đó $z = \\frac{1}{4} + \\frac{1}{4} = \\frac{1}{2} < 1$ (thỏa mãn thuộc $S_2$), cho giá trị $u\\left(-\\frac{1}{2}, -\\frac{1}{2}, \\frac{1}{2}\\right) = -\\frac{1}{2}$.\nBước 4 — Trên đường tròn giao tuyến $C: z = 1, \\; x^2 + y^2 = 1$: đặt $x = \\cos t, \\; y = \\sin t$ ($t \\in [0, 2\\pi]$), ta có $u = 1 + \\cos t + \\sin t = 1 + \\sqrt{2}\\sin\\left(t + \\frac{\\pi}{4}\\right) \\in [1 - \\sqrt{2}, \\; 1 + \\sqrt{2}]$. Giá trị lớn nhất trên $C$ là $1 + \\sqrt{2}$ tại $\\left(\\frac{\\sqrt{2}}{2}, \\frac{\\sqrt{2}}{2}, 1\\right)$, giá trị nhỏ nhất trên $C$ là $1 - \\sqrt{2}$ tại $\\left(-\\frac{\\sqrt{2}}{2}, -\\frac{\\sqrt{2}}{2}, 1\\right)$.\nBước 5 — So sánh các giá trị ứng viên: $\\left\\{-\\frac{1}{2}, \\; 1 - \\sqrt{2} \\approx -0,414, \\; 1 + \\sqrt{2} \\approx 2,414\\right\\}$. Vì $-0,5 < 1 - \\sqrt{2} < 1 + \\sqrt{2}$, kết luận $\\min_D u = -\\frac{1}{2}$ tại $\\left(-\\frac{1}{2}, -\\frac{1}{2}, \\frac{1}{2}\\right)$ và $\\max_D u = 1 + \\sqrt{2}$ tại $\\left(\\frac{\\sqrt{2}}{2}, \\frac{\\sqrt{2}}{2}, 1\\right)$.\nĐáp số: $\\min_D u = -\\dfrac{1}{2}$ tại $\\left(-\\dfrac{1}{2}, -\\dfrac{1}{2}, \\dfrac{1}{2}\\right)$; $\\max_D u = 1 + \\sqrt{2}$ tại $\\left(\\dfrac{\\sqrt{2}}{2}, \\dfrac{\\sqrt{2}}{2}, 1\\right)$.","final_answer":"$\\min_D u = -\\dfrac{1}{2}$ tại $\\left(-\\dfrac{1}{2}, -\\dfrac{1}{2}, \\dfrac{1}{2}\\right)$; $\\max_D u = 1 + \\sqrt{2}$ tại $\\left(\\dfrac{\\sqrt{2}}{2}, \\dfrac{\\sqrt{2}}{2}, 1\\right)$.","topic":"Giá trị lớn nhất và nhỏ nhất của hàm nhiều biến trên miền đóng bị chặn","verify_type":"other","source_problem":"Tìm giá trị nhỏ nhất và giá trị lớn nhất của hàm số sau:\n$$u = x + y + z \\quad \\text{với } x^2 + y^2 \\le z \\le 1$$","rubric":[{"criterion_id":"r1","description":"Phân tích cấu trúc miền đóng $D$ gồm phần trong, hai mặt biên $S_1, S_2$ và đường giao tuyến $C$ — Kiểm tra không có điểm dừng trong miền mở và trên đĩa mở $z = 1$","max_score":0.25},{"criterion_id":"r2","description":"Tìm đúng điểm dừng trên mặt paraboloid $z = x^2 + y^2$ và giá trị $u = -1/2$ — Tìm ra $(-1/2, -1/2, 1/2)$ thỏa mãn $z = 1/2 < 1$ và $u = -1/2$","max_score":0.35},{"criterion_id":"r3","description":"Tìm đúng cực trị trên đường tròn biên $x^2 + y^2 = 1, z = 1$ và so sánh kết luận — So sánh $-1/2 < 1 - \\sqrt{2} < 1 + \\sqrt{2}$, kết luận đúng cả min và max kèm tọa độ","max_score":0.4}]}'::jsonb,
        '{"min_value":"-Rational(1, 2)","min_point":"(-Rational(1, 2), -Rational(1, 2), Rational(1, 2))","max_value":"1 + sqrt(2)","max_point":"(sqrt(2)/2, sqrt(2)/2, 1)"}',
        '[{"step_id":"r1","step":"Phân tích cấu trúc miền đóng $D$ gồm phần trong, hai mặt biên $S_1, S_2$ và đường giao tuyến $C$","description":"Phân tích cấu trúc miền đóng $D$ gồm phần trong, hai mặt biên $S_1, S_2$ và đường giao tuyến $C$ — Kiểm tra không có điểm dừng trong miền mở và trên đĩa mở $z = 1$","points":0.25,"check_point":"Kiểm tra không có điểm dừng trong miền mở và trên đĩa mở $z = 1$"},{"step_id":"r2","step":"Tìm đúng điểm dừng trên mặt paraboloid $z = x^2 + y^2$ và giá trị $u = -1/2$","description":"Tìm đúng điểm dừng trên mặt paraboloid $z = x^2 + y^2$ và giá trị $u = -1/2$ — Tìm ra $(-1/2, -1/2, 1/2)$ thỏa mãn $z = 1/2 < 1$ và $u = -1/2$","points":0.35,"check_point":"Tìm ra $(-1/2, -1/2, 1/2)$ thỏa mãn $z = 1/2 < 1$ và $u = -1/2$"},{"step_id":"r3","step":"Tìm đúng cực trị trên đường tròn biên $x^2 + y^2 = 1, z = 1$ và so sánh kết luận","description":"Tìm đúng cực trị trên đường tròn biên $x^2 + y^2 = 1, z = 1$ và so sánh kết luận — So sánh $-1/2 < 1 - \\sqrt{2} < 1 + \\sqrt{2}$, kết luận đúng cả min và max kèm tọa độ","points":0.4,"check_point":"So sánh $-1/2 < 1 - \\sqrt{2} < 1 + \\sqrt{2}$, kết luận đúng cả min và max kèm tọa độ"}]'::jsonb,
        '[{"question":"Tại sao không thể chỉ xét đường tròn biên $x^2 + y^2 = 1, z = 1$ để tìm giá trị nhỏ nhất của hàm tuyến tính $u = x + y + z$?","expected_key_points":["Hàm tuyến tính luôn đạt cực trị trên biên của miền, nhưng biên của $D$ gồm cả mặt cong paraboloid $z = x^2 + y^2$ chứ không chỉ đường tròn trên đỉnh","Trên mặt cong paraboloid, điểm $(-1/2, -1/2, 1/2)$ có giá trị $-0,5$ nhỏ hơn giá trị nhỏ nhất trên đường tròn biên ($1 - \\sqrt{2} \\approx -0,414$)"]},{"question":"Nếu dùng nhân tử Lagrange cho ràng buộc $g(x,y,z) = x^2 + y^2 - z = 0$, ta có thu được đúng điểm $(-1/2, -1/2, 1/2)$ không?","expected_key_points":["Hệ Lagrange: $1 + 2\\lambda x = 0, \\; 1 + 2\\lambda y = 0, \\; 1 - \\lambda = 0$","Suy ra $\\lambda = 1$, do đó $x = y = -1/2$ và $z = x^2 + y^2 = 1/2$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '6725730b-c75c-5491-8b27-10a15ed6508a'::uuid, 'GT1-FINAL-SAMI-Q09', 9, 'written',
        'Tính tích phân xác định đối xứng trên [0, pi/2]',
        'Tính tích phân: $$I = \int_0^{\frac{\pi}{2}} \frac{\sqrt{\sin x}}{\sqrt{\sin x} + \sqrt{\cos x}}\,dx$$',
        '\int_0^{\frac{\pi}{2}} \frac{\sqrt{\sin x}}{\sqrt{\sin x} + \sqrt{\cos x}}\,dx',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '6725730b-c75c-5491-8b27-10a15ed6508a'::uuid, null,
        '{"solution":"Đặt $t = \\frac{\\pi}{2} - x \\Rightarrow x = \\frac{\\pi}{2} - t, \\; dx = -dt$.\nĐổi cận: $x = 0 \\Rightarrow t = \\frac{\\pi}{2}$; $x = \\frac{\\pi}{2} \\Rightarrow t = 0$.\nSử dụng $\\sin\\left(\\frac{\\pi}{2} - t\\right) = \\cos t$ và $\\cos\\left(\\frac{\\pi}{2} - t\\right) = \\sin t$, ta được $I = \\int_{\\pi/2}^0 \\frac{\\sqrt{\\cos t}}{\\sqrt{\\cos t} + \\sqrt{\\sin t}}(-dt) = \\int_0^{\\pi/2} \\frac{\\sqrt{\\cos x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}\\,dx$.\nCộng hai biểu thức của $I$: $2I = \\int_0^{\\pi/2} \\frac{\\sqrt{\\sin x} + \\sqrt{\\cos x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}\\,dx = \\int_0^{\\pi/2} 1\\,dx = \\frac{\\pi}{2}$.\nSuy ra $I = \\frac{\\pi}{4}$.\nĐáp số: $I = \\dfrac{\\pi}{4}$.","final_answer":"$I = \\dfrac{\\pi}{4}$.","topic":"Tích phân xác định — Phép đổi biến đối xứng","verify_type":"integral","source_problem":"Tính tích phân: $$I = \\int_0^{\\frac{\\pi}{2}} \\frac{\\sqrt{\\sin x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}\\,dx$$","rubric":[{"criterion_id":"r1","description":"Thực hiện phép đổi biến $t = \\frac{\\pi}{2} - x$ và đổi cận chính xác — Thu được $I = \\int_0^{\\pi/2} \\frac{\\sqrt{\\cos x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}\\,dx$","max_score":0.4},{"criterion_id":"r2","description":"Cộng hai tích phân tạo thành $2I = \\int_0^{\\pi/2} dx$ — Khử hoàn toàn căn thức lượng giác thành $2I = \\frac{\\pi}{2}$","max_score":0.4},{"criterion_id":"r3","description":"Kết luận $I = \\frac{\\pi}{4}$ — Kết quả $\\frac{\\pi}{4}$","max_score":0.2}]}'::jsonb,
        'pi/4',
        '[{"step_id":"r1","step":"Thực hiện phép đổi biến $t = \\frac{\\pi}{2} - x$ và đổi cận chính xác","description":"Thực hiện phép đổi biến $t = \\frac{\\pi}{2} - x$ và đổi cận chính xác — Thu được $I = \\int_0^{\\pi/2} \\frac{\\sqrt{\\cos x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}\\,dx$","points":0.4,"check_point":"Thu được $I = \\int_0^{\\pi/2} \\frac{\\sqrt{\\cos x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}\\,dx$"},{"step_id":"r2","step":"Cộng hai tích phân tạo thành $2I = \\int_0^{\\pi/2} dx$","description":"Cộng hai tích phân tạo thành $2I = \\int_0^{\\pi/2} dx$ — Khử hoàn toàn căn thức lượng giác thành $2I = \\frac{\\pi}{2}$","points":0.4,"check_point":"Khử hoàn toàn căn thức lượng giác thành $2I = \\frac{\\pi}{2}$"},{"step_id":"r3","step":"Kết luận $I = \\frac{\\pi}{4}$","description":"Kết luận $I = \\frac{\\pi}{4}$ — Kết quả $\\frac{\\pi}{4}$","points":0.2,"check_point":"Kết quả $\\frac{\\pi}{4}$"}]'::jsonb,
        '[{"question":"Tại sao không nên cố gắng tìm nguyên hàm sơ cấp của $\\frac{\\sqrt{\\sin x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}}$?","expected_key_points":["Nguyên hàm không biểu diễn gọn qua hàm sơ cấp và biến đổi trực tiếp rất phức tạp","Tích phân xác định có tính đối xứng $f(a+b-x) + f(x) = 1$ nên đổi biến $t = a+b-x$ giải ra ngay lập tức"]},{"question":"Nếu thay căn bậc hai bằng lũy thừa bậc $p > 0$ bất kỳ: $\\int_0^{\\pi/2} \\frac{\\sin^p x}{\\sin^p x + \\cos^p x}\\,dx$, kết quả có thay đổi không?","expected_key_points":["Không thay đổi, kết quả vẫn luôn bằng $\\frac{\\pi}{4}$ với mọi số thực $p$","Vì phép đổi biến $t = \\frac{\\pi}{2} - x$ luôn hoán đổi $\\sin^p x$ và $\\cos^p x$, giữ nguyên tổng bằng $1$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- >>> DSTT-FINAL-DE1 (7 written items, total 10.0 pts)
    select id into v_exam_id from public.methus_exam_sessions where code = 'DSTT-FINAL-DE1';
    if v_exam_id is null then
        v_exam_id := 'b773cb38-78dc-5dd7-8764-ada3c4e0bc3b'::uuid;
        insert into public.methus_exam_sessions (
            id, code, lecturer_id, source_exam_id, subject, topic, title,
            scoring, exam_template, scoring_scale, section_config,
            visibility, class_id, status, published_at
        ) values (
            v_exam_id, 'DSTT-FINAL-DE1', v_dstt_q03.lecturer_id, null, 'linear_algebra',
            'Đề thi thử cuối kỳ Đại số tuyến tính (Đề 1)', 'Đại số tuyến tính · Đề thi thử cuối kỳ Đề 1',
            '{"multiple_choice":0,"true_false":0,"written":10}'::jsonb, 'final', 10, '{"mcq":{"enabled":false,"count":0,"points_per_question":0},"true_false":{"enabled":false,"count":0,"points_per_question":0},"written":{"enabled":true,"count":7,"points_per_question":1.43}}'::jsonb,
            'shared', null, 'published', now()
        );
    else
        update public.methus_exam_sessions
        set subject = 'linear_algebra',
            topic = 'Đề thi thử cuối kỳ Đại số tuyến tính (Đề 1)',
            title = 'Đại số tuyến tính · Đề thi thử cuối kỳ Đề 1',
            scoring = '{"multiple_choice":0,"true_false":0,"written":10}'::jsonb,
            exam_template = 'final',
            scoring_scale = 10,
            section_config = '{"mcq":{"enabled":false,"count":0,"points_per_question":0},"true_false":{"enabled":false,"count":0,"points_per_question":0},"written":{"enabled":true,"count":7,"points_per_question":1.43}}'::jsonb,
            visibility = 'shared',
            class_id = null,
            status = 'published',
            published_at = coalesce(published_at, now())
        where id = v_exam_id;
    end if;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '426c32c3-0d31-50c3-bc0e-4b223f3b2c14'::uuid, 'DSTT-FINAL-DE1-Q01', 1, 'written',
        'Giải phương trình bậc 8 trên trường số phức bằng dạng lượng giác',
        'Giải phương trình sau trong trường số phức:
$$(z + 2)^8 + 3(z + 2)^2 = 0$$',
        '(z + 2)^8 + 3(z + 2)^2 = 0, \quad z \in \mathbb{C}',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '426c32c3-0d31-50c3-bc0e-4b223f3b2c14'::uuid, null,
        '{"solution":"Đặt $w = z + 2$. Phương trình trở thành $w^8 + 3w^2 = 0 \\iff w^2(w^6 + 3) = 0$.\nTrường hợp 1: $w^2 = 0 \\iff w = 0 \\iff z = -2$ (nghiệm bội 2).\nTrường hợp 2: $w^6 = -3$. Viết $-3$ dưới dạng lượng giác: $-3 = 3(\\cos\\pi + i\\sin\\pi)$.\nÁp dụng công thức căn bậc 6 của số phức: $w_k = \\sqrt[6]{3}\\left(\\cos\\frac{\\pi + k2\\pi}{6} + i\\sin\\frac{\\pi + k2\\pi}{6}\\right)$ với $k \\in \\{0, 1, 2, 3, 4, 5\\}$.\nSuy ra 6 nghiệm tương ứng là $z_k = -2 + \\sqrt[6]{3}\\left(\\cos\\frac{(2k+1)\\pi}{6} + i\\sin\\frac{(2k+1)\\pi}{6}\\right)$ ($k = 0,1,2,3,4,5$). Viết tường minh: $z_0 = -2 + \\sqrt[6]{3}\\left(\\frac{\\sqrt{3}}{2} + \\frac{1}{2}i\\right)$, $z_1 = -2 + \\sqrt[6]{3}\\,i$, $z_2 = -2 + \\sqrt[6]{3}\\left(-\\frac{\\sqrt{3}}{2} + \\frac{1}{2}i\\right)$, $z_3 = -2 + \\sqrt[6]{3}\\left(-\\frac{\\sqrt{3}}{2} - \\frac{1}{2}i\\right)$, $z_4 = -2 - \\sqrt[6]{3}\\,i$, $z_5 = -2 + \\sqrt[6]{3}\\left(\\frac{\\sqrt{3}}{2} - \\frac{1}{2}i\\right)$.\nĐáp số: $z = -2$ (nghiệm bội 2) và $z_k = -2 + \\sqrt[6]{3}\\left(\\cos\\dfrac{(2k+1)\\pi}{6} + i\\sin\\dfrac{(2k+1)\\pi}{6}\\right)$ với $k \\in \\{0, 1, 2, 3, 4, 5\\}$ (tổng cộng 7 nghiệm phân biệt).","final_answer":"$z = -2$ (nghiệm bội 2) và $z_k = -2 + \\sqrt[6]{3}\\left(\\cos\\dfrac{(2k+1)\\pi}{6} + i\\sin\\dfrac{(2k+1)\\pi}{6}\\right)$ với $k \\in \\{0, 1, 2, 3, 4, 5\\}$ (tổng cộng 7 nghiệm phân biệt).","topic":"Phương trình đa thức trong trường số phức","verify_type":"other","source_problem":"Giải phương trình sau trong trường số phức:\n$$(z + 2)^8 + 3(z + 2)^2 = 0$$","rubric":[{"criterion_id":"r1","description":"Phân tích nhân tử $(z+2)^2[(z+2)^6 + 3] = 0$ và tìm nghiệm $z = -2$ — Không chia mất nghiệm $z = -2$ (ghi nhận nghiệm bội 2)","max_score":0.3},{"criterion_id":"r2","description":"Chuyển $-3$ sang dạng lượng giác $3(\\cos\\pi + i\\sin\\pi)$ và áp dụng công thức căn bậc 6 — Đúng mô-đun $\\sqrt[6]{3}$ và argument $\\frac{\\pi + 2k\\pi}{6}$ với $k = 0,1,2,3,4,5$","max_score":0.4},{"criterion_id":"r3","description":"Kết luận đầy đủ tập nghiệm $z_k = -2 + w_k$ — Đủ 7 nghiệm phân biệt (8 nghiệm kể cả bội)","max_score":0.3}]}'::jsonb,
        '["-2","-2 + 3**Rational(1,6)*(sqrt(3)/2 + I/2)","-2 + 3**Rational(1,6)*I","-2 + 3**Rational(1,6)*(-sqrt(3)/2 + I/2)","-2 + 3**Rational(1,6)*(-sqrt(3)/2 - I/2)","-2 - 3**Rational(1,6)*I","-2 + 3**Rational(1,6)*(sqrt(3)/2 - I/2)"]',
        '[{"step_id":"r1","step":"Phân tích nhân tử $(z+2)^2[(z+2)^6 + 3] = 0$ và tìm nghiệm $z = -2$","description":"Phân tích nhân tử $(z+2)^2[(z+2)^6 + 3] = 0$ và tìm nghiệm $z = -2$ — Không chia mất nghiệm $z = -2$ (ghi nhận nghiệm bội 2)","points":0.3,"check_point":"Không chia mất nghiệm $z = -2$ (ghi nhận nghiệm bội 2)"},{"step_id":"r2","step":"Chuyển $-3$ sang dạng lượng giác $3(\\cos\\pi + i\\sin\\pi)$ và áp dụng công thức căn bậc 6","description":"Chuyển $-3$ sang dạng lượng giác $3(\\cos\\pi + i\\sin\\pi)$ và áp dụng công thức căn bậc 6 — Đúng mô-đun $\\sqrt[6]{3}$ và argument $\\frac{\\pi + 2k\\pi}{6}$ với $k = 0,1,2,3,4,5$","points":0.4,"check_point":"Đúng mô-đun $\\sqrt[6]{3}$ và argument $\\frac{\\pi + 2k\\pi}{6}$ với $k = 0,1,2,3,4,5$"},{"step_id":"r3","step":"Kết luận đầy đủ tập nghiệm $z_k = -2 + w_k$","description":"Kết luận đầy đủ tập nghiệm $z_k = -2 + w_k$ — Đủ 7 nghiệm phân biệt (8 nghiệm kể cả bội)","points":0.3,"check_point":"Đủ 7 nghiệm phân biệt (8 nghiệm kể cả bội)"}]'::jsonb,
        '[{"question":"Nếu chia hai vế cho $(z+2)^2$ ngay từ đầu để giải $(z+2)^6 = -3$ thì sai lầm ở đâu?","expected_key_points":["Làm mất nghiệm bội hai $z = -2$","Phương trình bậc 8 trên $\\mathbb{C}$ phải có đúng 8 nghiệm tính cả bội theo định lý cơ bản của đại số"]},{"question":"Vì sao không có nghiệm thực nào trong 6 nghiệm của $(z+2)^6 = -3$?","expected_key_points":["Với $z \\in \\mathbb{R}$, $(z+2)^6 \\ge 0$ không thể bằng $-3 < 0$","Trên mặt phẳng phức, các góc $\\frac{(2k+1)\\pi}{6}$ đều không là bội của $\\pi$ nên $\\sin\\varphi_k \\neq 0$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '37e71b4e-ae4c-5d9a-a4b0-7213f605a8bc'::uuid, 'DSTT-FINAL-DE1-Q02', 2, 'written',
        'Tìm điều kiện tham số m để hệ thuần nhất có nghiệm không tầm thường',
        'Tìm tất cả các số thực $m$ để hệ phương trình sau có nghiệm không tầm thường:
$$\begin{cases} -m x_1 + x_2 + (1-m)x_3 = 0 \\ x_1 + (1-m)x_2 - m x_3 = 0 \\ (1-m)x_1 - m x_2 + x_3 = 0 \end{cases}$$',
        '\begin{cases} -m x_1 + x_2 + (1-m)x_3 = 0 \\ x_1 + (1-m)x_2 - m x_3 = 0 \\ (1-m)x_1 - m x_2 + x_3 = 0 \end{cases}',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '37e71b4e-ae4c-5d9a-a4b0-7213f605a8bc'::uuid, null,
        '{"solution":"Hệ phương trình tuyến tính thuần nhất gồm 3 phương trình, 3 ẩn có nghiệm không tầm thường khi và chỉ khi định thức của ma trận hệ số $A$ bằng $0$: $\\det(A) = 0$.\nXét $\\det(A) = \\begin{vmatrix} -m & 1 & 1-m \\\\ 1 & 1-m & -m \\\\ 1-m & -m & 1 \\end{vmatrix}$. Cộng cột 2 và cột 3 vào cột 1 (định thức không đổi), mỗi phần tử cột 1 bằng $2 - 2m = 2(1-m)$.\nĐưa nhân tử $2(1-m)$ ra ngoài: $\\det(A) = 2(1-m) \\begin{vmatrix} 1 & 1 & 1-m \\\\ 1 & 1-m & -m \\\\ 1 & -m & 1 \\end{vmatrix}$.\nThực hiện $h_2 - h_1 \\to h_2$ và $h_3 - h_1 \\to h_3$: $\\det(A) = 2(1-m) \\begin{vmatrix} 1 & 1 & 1-m \\\\ 0 & -m & -1 \\\\ 0 & -m-1 & m \\end{vmatrix} = 2(1-m)\\big[ (-m)m - (-1)(-m-1) \\big] = 2(1-m)(-m^2 - m - 1) = 2(m-1)(m^2 + m + 1)$.\nGiải phương trình $\\det(A) = 0$: vì $m^2 + m + 1 = \\left(m + \\frac{1}{2}\\right)^2 + \\frac{3}{4} > 0$ với mọi $m \\in \\mathbb{R}$, nên $\\det(A) = 0 \\iff m = 1$.\nĐáp số: $m = 1$.","final_answer":"$m = 1$.","topic":"Hệ phương trình tuyến tính thuần nhất có tham số","verify_type":"determinant","source_problem":"Tìm tất cả các số thực $m$ để hệ phương trình sau có nghiệm không tầm thường:\n$$\\begin{cases} -m x_1 + x_2 + (1-m)x_3 = 0 \\\\ x_1 + (1-m)x_2 - m x_3 = 0 \\\\ (1-m)x_1 - m x_2 + x_3 = 0 \\end{cases}$$","rubric":[{"criterion_id":"r1","description":"Nêu đúng điều kiện tương đương $\\det(A) = 0$ cho hệ thuần nhất vuông $3 \\times 3$ — Hệ $Ax = 0$ có nghiệm không tầm thường $\\iff \\det(A) = 0$","max_score":0.2},{"criterion_id":"r2","description":"Tính đúng định thức $\\det(A) = 2(m-1)(m^2 + m + 1)$ — Biến đổi sơ cấp chính xác, không sai dấu","max_score":0.5},{"criterion_id":"r3","description":"Chứng minh $m^2 + m + 1 > 0 \\; \\forall m \\in \\mathbb{R}$ và kết luận $m = 1$ — Loại nghiệm phức, kết luận duy nhất $m = 1$","max_score":0.3}]}'::jsonb,
        '{"det":"2*(m - 1)*(m**2 + m + 1)","real_m":"[1]"}',
        '[{"step_id":"r1","step":"Nêu đúng điều kiện tương đương $\\det(A) = 0$ cho hệ thuần nhất vuông $3 \\times 3$","description":"Nêu đúng điều kiện tương đương $\\det(A) = 0$ cho hệ thuần nhất vuông $3 \\times 3$ — Hệ $Ax = 0$ có nghiệm không tầm thường $\\iff \\det(A) = 0$","points":0.2,"check_point":"Hệ $Ax = 0$ có nghiệm không tầm thường $\\iff \\det(A) = 0$"},{"step_id":"r2","step":"Tính đúng định thức $\\det(A) = 2(m-1)(m^2 + m + 1)$","description":"Tính đúng định thức $\\det(A) = 2(m-1)(m^2 + m + 1)$ — Biến đổi sơ cấp chính xác, không sai dấu","points":0.5,"check_point":"Biến đổi sơ cấp chính xác, không sai dấu"},{"step_id":"r3","step":"Chứng minh $m^2 + m + 1 > 0 \\; \\forall m \\in \\mathbb{R}$ và kết luận $m = 1$","description":"Chứng minh $m^2 + m + 1 > 0 \\; \\forall m \\in \\mathbb{R}$ và kết luận $m = 1$ — Loại nghiệm phức, kết luận duy nhất $m = 1$","points":0.3,"check_point":"Loại nghiệm phức, kết luận duy nhất $m = 1$"}]'::jsonb,
        '[{"question":"Điều kiện $\\det(A) = 0$ chỉ dùng được khi nào? Nếu hệ thuần nhất có 3 phương trình và 4 ẩn thì sao?","expected_key_points":["Chỉ dùng được khi ma trận hệ số $A$ là ma trận vuông (số phương trình bằng số ẩn)","Nếu hệ có ít phương trình hơn số ẩn ($m < n$) thì $r(A) \\le m < n$ nên luôn có nghiệm không tầm thường"]},{"question":"Khi $m = 1$, hệ phương trình trở thành gì và không gian nghiệm có số chiều bằng bao nhiêu?","expected_key_points":["Khi $m = 1$: $-x_1 + x_2 = 0, \\; x_1 - x_3 = 0, \\; -x_2 + x_3 = 0 \\iff x_1 = x_2 = x_3$","Hạng $r(A) = 2$ nên không gian nghiệm có số chiều $3 - 2 = 1$, sinh bởi $(1, 1, 1)$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '555175d0-b0e8-51d3-845a-85677a8c67f1'::uuid, 'DSTT-FINAL-DE1-Q03', 3, 'written',
        'Xác định cơ sở và số chiều của không gian con sinh bởi 4 đa thức trong P_2[x]',
        'Trong $P_2[x]$, không gian véctơ tất cả các đa thức với hệ số thực bậc không quá $2$, cho các véctơ:
$$v_1 = -1 - 3x - x^2; \quad v_2 = 4 + 11x + 3x^2; \quad v_3 = 1 + 5x + 3x^2; \quad v_4 = 3x + 3x^2$$
Xác định một cơ sở và số chiều của không gian con $W = \operatorname{span}\{v_1, v_2, v_3, v_4\}$ trong $P_2[x]$.',
        'W = \operatorname{span}\{-1-3x-x^2,\; 4+11x+3x^2,\; 1+5x+3x^2,\; 3x+3x^2\} \subset P_2[x]',
        null,
        1.5
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '555175d0-b0e8-51d3-845a-85677a8c67f1'::uuid, null,
        '{"solution":"Chọn cơ sở chính tắc của $P_2[x]$ là $E = \\{1, x, x^2\\}$. Tọa độ của các véctơ trong cơ sở $E$ là: $[v_1]_E = (-1, -3, -1)$, $[v_2]_E = (4, 11, 3)$, $[v_3]_E = (1, 5, 3)$, $[v_4]_E = (0, 3, 3)$.\nLập ma trận $A$ gồm các hàng là tọa độ của $v_1, v_2, v_3, v_4$: $A = \\begin{pmatrix} -1 & -3 & -1 \\\\ 4 & 11 & 3 \\\\ 1 & 5 & 3 \\\\ 0 & 3 & 3 \\end{pmatrix}$.\nBiến đổi sơ cấp theo hàng (không làm thay đổi không gian hàng): đổi dấu $h_1 \\to -h_1$: $(1, 3, 1)$; tiếp theo $h_2 - 4h_1 \\to h_2$: $(0, -1, -1)$; $h_3 - h_1 \\to h_3$: $(0, 2, 2)$; giữ nguyên $h_4 = (0, 3, 3)$.\nTiếp tục khử bằng hàng 2 mới $(-h_2 \\to h_2: (0, 1, 1))$: $h_3 - 2h_2 \\to (0, 0, 0)$ và $h_4 - 3h_2 \\to (0, 0, 0)$. Thu được dạng bậc thang rút gọn (nếu khử thêm $h_1 - 3h_2 \\to h_1$): $\\begin{pmatrix} 1 & 0 & -2 \\\\ 0 & 1 & 1 \\\\ 0 & 0 & 0 \\\\ 0 & 0 & 0 \\end{pmatrix}$.\nMa trận bậc thang có đúng $2$ hàng khác không nên $r(A) = 2$, suy ra $\\dim W = 2$.\nVì hai hàng đầu tương ứng $v_1, v_2$ độc lập tuyến tính (chúng không tỉ lệ với nhau), nên có thể chọn cơ sở của $W$ là $\\{v_1, v_2\\} = \\{-1 - 3x - x^2, \\; 4 + 11x + 3x^2\\}$ (hoặc cơ sở gọn từ dạng bậc thang rút gọn: $\\{1 - 2x^2, \\; x + x^2\\}$). Kiểm tra: $v_3 = -9v_1 - 2v_2$ và $v_4 = -12v_1 - 3v_2$.\nĐáp số: $\\dim W = 2$; một cơ sở của $W$ là $\\{-1 - 3x - x^2, \\; 4 + 11x + 3x^2\\}$ (hoặc $\\{1 - 2x^2, \\; x + x^2\\}$).","final_answer":"$\\dim W = 2$; một cơ sở của $W$ là $\\{-1 - 3x - x^2, \\; 4 + 11x + 3x^2\\}$ (hoặc $\\{1 - 2x^2, \\; x + x^2\\}$).","topic":"Không gian véctơ con, cơ sở và số chiều trong P_2[x]","verify_type":"subspace_basis","source_problem":"Trong $P_2[x]$, không gian véctơ tất cả các đa thức với hệ số thực bậc không quá $2$, cho các véctơ:\n$$v_1 = -1 - 3x - x^2; \\quad v_2 = 4 + 11x + 3x^2; \\quad v_3 = 1 + 5x + 3x^2; \\quad v_4 = 3x + 3x^2$$\nXác định một cơ sở và số chiều của không gian con $W = \\operatorname{span}\\{v_1, v_2, v_3, v_4\\}$ trong $P_2[x]$.","rubric":[{"criterion_id":"r1","description":"Chuyển đúng các đa thức sang ma trận tọa độ trong cơ sở chính tắc $\\{1, x, x^2\\}$ — Lập đúng ma trận 4 hàng $\\times$ 3 cột (hoặc 3 hàng $\\times$ 4 cột)","max_score":0.2},{"criterion_id":"r2","description":"Biến đổi sơ cấp đưa về dạng bậc thang và xác định đúng $\\dim W = 2$ — Tính đúng hạng $r = 2$ và suy ra $\\dim W = 2$","max_score":0.47},{"criterion_id":"r3","description":"Chỉ ra một cơ sở hợp lệ của $W$ dưới dạng đa thức trong $P_2[x]$ — Viết kết quả là các đa thức thuộc $W$ (không chỉ dừng ở tọa độ) và đúng 2 đa thức ĐLTT","max_score":0.33}]}'::jsonb,
        '{"dim":2,"basis_coords_rref":"Matrix([[1, 0, -2], [0, 1, 1]])","basis_original_subset":"Matrix([[-1, -3, -1], [4, 11, 3]])"}',
        '[{"step_id":"r1","step":"Chuyển đúng các đa thức sang ma trận tọa độ trong cơ sở chính tắc $\\{1, x, x^2\\}$","description":"Chuyển đúng các đa thức sang ma trận tọa độ trong cơ sở chính tắc $\\{1, x, x^2\\}$ — Lập đúng ma trận 4 hàng $\\times$ 3 cột (hoặc 3 hàng $\\times$ 4 cột)","points":0.3,"check_point":"Lập đúng ma trận 4 hàng $\\times$ 3 cột (hoặc 3 hàng $\\times$ 4 cột)"},{"step_id":"r2","step":"Biến đổi sơ cấp đưa về dạng bậc thang và xác định đúng $\\dim W = 2$","description":"Biến đổi sơ cấp đưa về dạng bậc thang và xác định đúng $\\dim W = 2$ — Tính đúng hạng $r = 2$ và suy ra $\\dim W = 2$","points":0.7,"check_point":"Tính đúng hạng $r = 2$ và suy ra $\\dim W = 2$"},{"step_id":"r3","step":"Chỉ ra một cơ sở hợp lệ của $W$ dưới dạng đa thức trong $P_2[x]$","description":"Chỉ ra một cơ sở hợp lệ của $W$ dưới dạng đa thức trong $P_2[x]$ — Viết kết quả là các đa thức thuộc $W$ (không chỉ dừng ở tọa độ) và đúng 2 đa thức ĐLTT","points":0.5,"check_point":"Viết kết quả là các đa thức thuộc $W$ (không chỉ dừng ở tọa độ) và đúng 2 đa thức ĐLTT"}]'::jsonb,
        '[{"question":"Khi xếp các véctơ thành HÀNG rồi biến đổi sơ cấp theo hàng, các hàng khác không ở ma trận bậc thang có nằm trong $W$ không? Còn nếu xếp thành CỘT rồi biến đổi theo hàng thì sao?","expected_key_points":["Xếp theo hàng: phép biến đổi hàng bảo toàn không gian hàng, nên các hàng khác không của ma trận bậc thang chính là một cơ sở của $W$","Xếp theo cột: phép biến đổi hàng làm thay đổi không gian cột, nên chỉ dùng vị trí cột trụ để chọn các véctơ gốc ban đầu $v_1, v_2$ làm cơ sở"]},{"question":"Tại sao $\\dim W$ không thể lớn hơn $3$ dù $W$ được sinh bởi $4$ đa thức?","expected_key_points":["$W$ là không gian con của $P_2[x]$, mà $\\dim P_2[x] = 3$ (cơ sở $\\{1, x, x^2\\}$)","Mọi không gian con của không gian 3 chiều đều có số chiều $\\le 3$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '39b8b4b3-e576-588e-b15b-668c9fa0fae0'::uuid, 'DSTT-FINAL-DE1-Q04', 4, 'written',
        'Tìm ma trận của toán tử tuyến tính, Ker(f) và hình chiếu trực giao trong R^3',
        'Cho toán tử tuyến tính $f: \mathbb{R}^3 \to \mathbb{R}^3$ biết rằng:
$$f(1, -1, 0) = (0, 1, 1); \quad f(1, 0, -1) = (2, 1, 5) \quad \text{và} \quad f(1, 1, 2) = (0, 5, 5)$$
a) Viết ma trận của $f$ trong cơ sở chính tắc $\mathbb{R}^3$.
b) Tìm tất cả các số thực $m, n$ để véctơ $v = (-2, m, n)$ thuộc $\operatorname{Ker}(f)$.
c) Với tích vô hướng thông thường trên $\mathbb{R}^3$, tìm hình chiếu trực giao của véctơ $u = (1, 3, 1)$ lên $\operatorname{Ker}(f)$.',
        'f(1,-1,0)=(0,1,1), \; f(1,0,-1)=(2,1,5), \; f(1,1,2)=(0,5,5); \; v=(-2,m,n), \; u=(1,3,1)',
        null,
        2.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '39b8b4b3-e576-588e-b15b-668c9fa0fae0'::uuid, null,
        '{"solution":"Ý a): Đặt $u_1 = (1, -1, 0), \\; u_2 = (1, 0, -1), \\; u_3 = (1, 1, 2)$ và ma trận chuyển cột $U = \\begin{pmatrix} 1 & 1 & 1 \\\\ -1 & 0 & 1 \\\\ 0 & -1 & 2 \\end{pmatrix}$, ma trận ảnh $V = \\begin{pmatrix} 0 & 2 & 0 \\\\ 1 & 1 & 5 \\\\ 1 & 5 & 5 \\end{pmatrix}$.\nTa có $\\det(U) = 4 \\neq 0$ nên $U$ khả nghịch và ma trận của $f$ trong cơ sở chính tắc thỏa $A U = V \\iff A = V U^{-1}$.\nTính $U^{-1} = \\frac{1}{4}\\begin{pmatrix} 1 & -3 & 1 \\\\ 2 & 2 & -2 \\\\ 1 & 1 & 1 \\end{pmatrix}$ (hoặc biểu diễn trực tiếp $e_1, e_2, e_3$ qua $u_1, u_2, u_3$): $A = V U^{-1} = \\begin{pmatrix} 1 & 1 & -1 \\\\ 2 & 1 & 1 \\\\ 4 & 3 & -1 \\end{pmatrix}$. Kiểm tra: $A u_1 = (0,1,1)^T$, $A u_2 = (2,1,5)^T$, $A u_3 = (0,5,5)^T$.\nÝ b): Tìm $\\operatorname{Ker}(f) = \\{x \\in \\mathbb{R}^3 \\mid Ax = 0\\}$. Giải hệ $\\begin{cases} x_1 + x_2 - x_3 = 0 \\\\ 2x_1 + x_2 + x_3 = 0 \\\\ 4x_1 + 3x_2 - x_3 = 0 \\end{cases}$. Nhận xét phương trình 3 là tổng của $2 \\times (\\text{pt1}) + (\\text{pt2})$.\nTừ hai phương trình đầu: trừ $(2) - (1)$ được $x_1 + 2x_3 = 0 \\Rightarrow x_1 = -2x_3$, thay vào $(1)$ được $x_2 = x_3 - x_1 = 3x_3$. Vậy $\\operatorname{Ker}(f) = \\{(-2t, 3t, t) \\mid t \\in \\mathbb{R}\\} = \\operatorname{span}\\{(-2, 3, 1)\\}$.\nDo đó $v = (-2, m, n) \\in \\operatorname{Ker}(f) \\iff \\exists t: (-2, m, n) = (-2t, 3t, t) \\iff t = 1 \\Rightarrow m = 3, \\; n = 1$.\nÝ c): Không gian $\\operatorname{Ker}(f)$ có cơ sở gồm một véctơ $w = (-2, 3, 1)$. Hình chiếu trực giao của $u = (1, 3, 1)$ lên $\\operatorname{Ker}(f)$ là:\n$$\\operatorname{proj}_{\\operatorname{Ker}(f)}(u) = \\frac{\\langle u, w \\rangle}{\\|w\\|^2} w = \\frac{1(-2) + 3(3) + 1(1)}{(-2)^2 + 3^2 + 1^2} (-2, 3, 1) = \\frac{8}{14}(-2, 3, 1) = \\frac{4}{7}(-2, 3, 1) = \\left(-\\frac{8}{7}, \\frac{12}{7}, \\frac{4}{7}\\right).$$\nĐáp số: a) $A = \\begin{pmatrix} 1 & 1 & -1 \\\\ 2 & 1 & 1 \\\\ 4 & 3 & -1 \\end{pmatrix}$; b) $m = 3, \\; n = 1$; c) $\\operatorname{proj}_{\\operatorname{Ker}(f)}(u) = \\left(-\\dfrac{8}{7}, \\dfrac{12}{7}, \\dfrac{4}{7}\\right)$.","final_answer":"a) $A = \\begin{pmatrix} 1 & 1 & -1 \\\\ 2 & 1 & 1 \\\\ 4 & 3 & -1 \\end{pmatrix}$; b) $m = 3, \\; n = 1$; c) $\\operatorname{proj}_{\\operatorname{Ker}(f)}(u) = \\left(-\\dfrac{8}{7}, \\dfrac{12}{7}, \\dfrac{4}{7}\\right)$.","topic":"Toán tử tuyến tính, ma trận, hạt nhân và hình chiếu trực giao","verify_type":"matrix_op","source_problem":"Cho toán tử tuyến tính $f: \\mathbb{R}^3 \\to \\mathbb{R}^3$ biết rằng:\n$$f(1, -1, 0) = (0, 1, 1); \\quad f(1, 0, -1) = (2, 1, 5) \\quad \\text{và} \\quad f(1, 1, 2) = (0, 5, 5)$$\na) Viết ma trận của $f$ trong cơ sở chính tắc $\\mathbb{R}^3$.\nb) Tìm tất cả các số thực $m, n$ để véctơ $v = (-2, m, n)$ thuộc $\\operatorname{Ker}(f)$.\nc) Với tích vô hướng thông thường trên $\\mathbb{R}^3$, tìm hình chiếu trực giao của véctơ $u = (1, 3, 1)$ lên $\\operatorname{Ker}(f)$.","rubric":[{"criterion_id":"r1","description":"Ý a: Thiết lập quan hệ $A = V U^{-1}$ và tính đúng ma trận chính tắc $A$ — $A = \\begin{pmatrix} 1 & 1 & -1 \\\\ 2 & 1 & 1 \\\\ 4 & 3 & -1 \\end{pmatrix}$","max_score":0.4},{"criterion_id":"r2","description":"Ý b: Giải hệ $Av = 0$ (hoặc tìm cơ sở $\\operatorname{Ker}(f)$) và kết luận $m = 3, n = 1$ — Tìm đúng $\\operatorname{Ker}(f) = \\operatorname{span}\\{(-2,3,1)\\}$ và $m = 3, n = 1$","max_score":0.3},{"criterion_id":"r3","description":"Ý c: Áp dụng công thức hình chiếu trực giao lên không gian 1 chiều và tính chính xác — $\\langle u, w \\rangle = 8, \\|w\\|^2 = 14$, kết quả $(-8/7, 12/7, 4/7)$","max_score":0.3}]}'::jsonb,
        '{"a_matrix":"Matrix([[1, 1, -1], [2, 1, 1], [4, 3, -1]])","b_m":"3","b_n":"1","c_projection":"Matrix([-Rational(8, 7), Rational(12, 7), Rational(4, 7)])"}',
        '[{"step_id":"r1","step":"Ý a: Thiết lập quan hệ $A = V U^{-1}$ và tính đúng ma trận chính tắc $A$","description":"Ý a: Thiết lập quan hệ $A = V U^{-1}$ và tính đúng ma trận chính tắc $A$ — $A = \\begin{pmatrix} 1 & 1 & -1 \\\\ 2 & 1 & 1 \\\\ 4 & 3 & -1 \\end{pmatrix}$","points":0.8,"check_point":"$A = \\begin{pmatrix} 1 & 1 & -1 \\\\ 2 & 1 & 1 \\\\ 4 & 3 & -1 \\end{pmatrix}$"},{"step_id":"r2","step":"Ý b: Giải hệ $Av = 0$ (hoặc tìm cơ sở $\\operatorname{Ker}(f)$) và kết luận $m = 3, n = 1$","description":"Ý b: Giải hệ $Av = 0$ (hoặc tìm cơ sở $\\operatorname{Ker}(f)$) và kết luận $m = 3, n = 1$ — Tìm đúng $\\operatorname{Ker}(f) = \\operatorname{span}\\{(-2,3,1)\\}$ và $m = 3, n = 1$","points":0.6,"check_point":"Tìm đúng $\\operatorname{Ker}(f) = \\operatorname{span}\\{(-2,3,1)\\}$ và $m = 3, n = 1$"},{"step_id":"r3","step":"Ý c: Áp dụng công thức hình chiếu trực giao lên không gian 1 chiều và tính chính xác","description":"Ý c: Áp dụng công thức hình chiếu trực giao lên không gian 1 chiều và tính chính xác — $\\langle u, w \\rangle = 8, \\|w\\|^2 = 14$, kết quả $(-8/7, 12/7, 4/7)$","points":0.6,"check_point":"$\\langle u, w \\rangle = 8, \\|w\\|^2 = 14$, kết quả $(-8/7, 12/7, 4/7)$"}]'::jsonb,
        '[{"question":"Tại sao $A = V U^{-1}$ chứ không phải $U^{-1} V$? Nhầm thứ tự nhân ma trận dẫn đến lỗi gì?","expected_key_points":["Với từng cột $u_j$ của $U$, ta có $A u_j = v_j$, ghép 3 cột lại thành phương trình ma trận $A U = V$","Nhân phải hai vế với $U^{-1}$ được $A = V U^{-1}$; nhân trái $U^{-1} V$ cho kết quả sai vì phép nhân ma trận không giao hoán"]},{"question":"Làm thế nào kiểm tra nhanh kết quả hình chiếu $p = \\left(-\\frac{8}{7}, \\frac{12}{7}, \\frac{4}{7}\\right)$ ở ý c là đúng?","expected_key_points":["Kiểm tra $p \\in \\operatorname{Ker}(f)$ (tỉ lệ với $(-2, 3, 1)$)","Kiểm tra hiệu $u - p = \\left(\\frac{15}{7}, \\frac{9}{7}, \\frac{3}{7}\\right)$ vuông góc với $w = (-2, 3, 1)$: $\\frac{-30 + 27 + 3}{7} = 0$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '9e9c6aca-2161-50a1-82cf-a60373b188f5'::uuid, 'DSTT-FINAL-DE1-Q05', 5, 'written',
        'Chéo hóa trực giao và đưa mặt bậc hai về dạng chính tắc',
        'Trong hệ tọa độ Descartes $Oxyz$, cho mặt bậc hai có phương trình là:
$$x^2 + y^2 - 2xz + 2yz - 2x + 4y = \frac{3}{2}$$
a) Viết phương trình trên dưới dạng ma trận và tìm tất cả các giá trị riêng của ma trận đối xứng tương ứng với dạng toàn phương xuất hiện trong phương trình.
b) Đưa mặt bậc hai trên về dạng chính tắc bằng phương pháp chéo hoá trực giao và tịnh tiến.',
        'x^2 + y^2 - 2xz + 2yz - 2x + 4y = \frac{3}{2}',
        null,
        2.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '9e9c6aca-2161-50a1-82cf-a60373b188f5'::uuid, null,
        '{"solution":"Ý a): Đặt $X = \\begin{pmatrix} x \\\\ y \\\\ z \\end{pmatrix}$, ma trận đối xứng của dạng toàn phương $Q(x,y,z) = x^2 + y^2 - 2xz + 2yz$ là $A = \\begin{pmatrix} 1 & 0 & -1 \\\\ 0 & 1 & 1 \\\\ -1 & 1 & 0 \\end{pmatrix}$, và $B = \\begin{pmatrix} -2 \\\\ 4 \\\\ 0 \\end{pmatrix}$. Phương trình mặt bậc hai dạng ma trận là $X^T A X + B^T X = \\frac{3}{2}$.\nTìm giá trị riêng của $A$: $\\det(A - \\lambda I) = \\begin{vmatrix} 1-\\lambda & 0 & -1 \\\\ 0 & 1-\\lambda & 1 \\\\ -1 & 1 & -\\lambda \\end{vmatrix} = (1-\\lambda)\\big[(1-\\lambda)(-\\lambda) - 1\\big] - 1\\big[0 + (1-\\lambda)\\big] = (1-\\lambda)(\\lambda^2 - \\lambda - 2) = -(\\lambda - 1)(\\lambda - 2)(\\lambda + 1)$.\nVậy $A$ có 3 giá trị riêng phân biệt: $\\lambda_1 = -1, \\; \\lambda_2 = 1, \\; \\lambda_3 = 2$.\nÝ b): Tìm các véctơ riêng đơn vị ứng với từng giá trị riêng (vì $A$ đối xứng nên các véctơ riêng ứng với trị riêng phân biệt tự động trực giao với nhau):\n• $\\lambda_1 = -1$: $(A + I)v = 0 \\Rightarrow v_1 = (1, -1, 2)^T$, chuẩn hóa $e_1 = \\left(\\frac{1}{\\sqrt{6}}, -\\frac{1}{\\sqrt{6}}, \\frac{2}{\\sqrt{6}}\\right)^T$.\n• $\\lambda_2 = 1$: $(A - I)v = 0 \\Rightarrow v_2 = (1, 1, 0)^T$, chuẩn hóa $e_2 = \\left(\\frac{1}{\\sqrt{2}}, \\frac{1}{\\sqrt{2}}, 0\\right)^T$.\n• $\\lambda_3 = 2$: $(A - 2I)v = 0 \\Rightarrow v_3 = (-1, 1, 1)^T$, chuẩn hóa $e_3 = \\left(-\\frac{1}{\\sqrt{3}}, \\frac{1}{\\sqrt{3}}, \\frac{1}{\\sqrt{3}}\\right)^T$.\nLập ma trận trực giao $P = [e_1 \\; e_2 \\; e_3] = \\begin{pmatrix} 1/\\sqrt{6} & 1/\\sqrt{2} & -1/\\sqrt{3} \\\\ -1/\\sqrt{6} & 1/\\sqrt{2} & 1/\\sqrt{3} \\\\ 2/\\sqrt{6} & 0 & 1/\\sqrt{3} \\end{pmatrix}$ (có $\\det P = 1$, $P^T A P = \\operatorname{diag}(-1, 1, 2)$). Thực hiện phép quay trục tọa độ $X = P y$ với $y = (y_1, y_2, y_3)^T$.\nTính phần tuyến tính mới: $B^T P = (-2, 4, 0) P = \\left(-\\sqrt{6}, \\; \\sqrt{2}, \\; 2\\sqrt{3}\\right)$. Phương trình trở thành:\n$$-y_1^2 + y_2^2 + 2y_3^2 - \\sqrt{6} y_1 + \\sqrt{2} y_2 + 2\\sqrt{3} y_3 = \\frac{3}{2}.$$\nNhóm bình phương đủ:\n$$-\\left(y_1 + \\frac{\\sqrt{6}}{2}\\right)^2 + \\frac{3}{2} + \\left(y_2 + \\frac{\\sqrt{2}}{2}\\right)^2 - \\frac{1}{2} + 2\\left(y_3 + \\frac{\\sqrt{3}}{2}\\right)^2 - \\frac{3}{2} = \\frac{3}{2} \\iff -\\left(y_1 + \\frac{\\sqrt{6}}{2}\\right)^2 + \\left(y_2 + \\frac{\\sqrt{2}}{2}\\right)^2 + 2\\left(y_3 + \\frac{\\sqrt{3}}{2}\\right)^2 = 2.$$\nThực hiện phép tịnh tiến $Y_1 = y_1 + \\frac{\\sqrt{6}}{2}, \\; Y_2 = y_2 + \\frac{\\sqrt{2}}{2}, \\; Y_3 = y_3 + \\frac{\\sqrt{3}}{2}$, thu được phương trình chính tắc: $-\\frac{Y_1^2}{2} + \\frac{Y_2^2}{2} + Y_3^2 = 1$ (mặt hyperboloid một tầng).\nĐáp số: a) $X^T A X + B^T X = \\dfrac{3}{2}$ với $A = \\begin{pmatrix} 1 & 0 & -1 \\\\ 0 & 1 & 1 \\\\ -1 & 1 & 0 \\end{pmatrix}$, $B = \\begin{pmatrix} -2 \\\\ 4 \\\\ 0 \\end{pmatrix}$; giá trị riêng $\\lambda \\in \\{-1, 1, 2\\}$.\nb) Dạng chính tắc: $-\\dfrac{Y_1^2}{2} + \\dfrac{Y_2^2}{2} + Y_3^2 = 1$ (hay $-Y_1^2 + Y_2^2 + 2Y_3^2 = 2$, mặt hyperboloid một tầng).","final_answer":"a) $X^T A X + B^T X = \\dfrac{3}{2}$ với $A = \\begin{pmatrix} 1 & 0 & -1 \\\\ 0 & 1 & 1 \\\\ -1 & 1 & 0 \\end{pmatrix}$, $B = \\begin{pmatrix} -2 \\\\ 4 \\\\ 0 \\end{pmatrix}$; giá trị riêng $\\lambda \\in \\{-1, 1, 2\\}$.\nb) Dạng chính tắc: $-\\dfrac{Y_1^2}{2} + \\dfrac{Y_2^2}{2} + Y_3^2 = 1$ (hay $-Y_1^2 + Y_2^2 + 2Y_3^2 = 2$, mặt hyperboloid một tầng).","topic":"Dạng toàn phương, chéo hóa trực giao và nhận dạng mặt bậc hai","verify_type":"matrix_op","source_problem":"Trong hệ tọa độ Descartes $Oxyz$, cho mặt bậc hai có phương trình là:\n$$x^2 + y^2 - 2xz + 2yz - 2x + 4y = \\frac{3}{2}$$\na) Viết phương trình trên dưới dạng ma trận và tìm tất cả các giá trị riêng của ma trận đối xứng tương ứng với dạng toàn phương xuất hiện trong phương trình.\nb) Đưa mặt bậc hai trên về dạng chính tắc bằng phương pháp chéo hoá trực giao và tịnh tiến.","rubric":[{"criterion_id":"r1","description":"Ý a: Viết đúng ma trận đối xứng $A$, véctơ $B$ và phương trình ma trận — Chia đôi đúng các hệ số chéo $-2xz \\to a_{13}=a_{31}=-1$, $+2yz \\to a_{23}=a_{32}=1$","max_score":0.2},{"criterion_id":"r2","description":"Ý a: Giải phương trình đặc trưng tìm đúng 3 giá trị riêng $-1, 1, 2$ — Đa thức đặc trưng $-(\\lambda-1)(\\lambda-2)(\\lambda+1) = 0$","max_score":0.2},{"criterion_id":"r3","description":"Ý b: Tìm hệ véctơ riêng trực chuẩn và lập ma trận trực giao $P$ — $P^T P = I$ và $P^T A P = \\operatorname{diag}(-1, 1, 2)$","max_score":0.3},{"criterion_id":"r4","description":"Ý b: Biến đổi phần bậc nhất $B^T P$, hoàn thành bình phương, tịnh tiến và kết luận dạng chính tắc — Thu được $-\\frac{Y_1^2}{2} + \\frac{Y_2^2}{2} + Y_3^2 = 1$ (hyperboloid một tầng)","max_score":0.3}]}'::jsonb,
        '{"A":"Matrix([[1, 0, -1], [0, 1, 1], [-1, 1, 0]])","B":"Matrix([-2, 4, 0])","eigenvalues":"[-1, 1, 2]","P":"Matrix([[sqrt(6)/6, sqrt(2)/2, -sqrt(3)/3], [-sqrt(6)/6, sqrt(2)/2, sqrt(3)/3], [sqrt(6)/3, 0, sqrt(3)/3]])","canonical_lhs_eq_zero":"-Y1**2 + Y2**2 + 2*Y3**2 - 2"}',
        '[{"step_id":"r1","step":"Ý a: Viết đúng ma trận đối xứng $A$, véctơ $B$ và phương trình ma trận","description":"Ý a: Viết đúng ma trận đối xứng $A$, véctơ $B$ và phương trình ma trận — Chia đôi đúng các hệ số chéo $-2xz \\to a_{13}=a_{31}=-1$, $+2yz \\to a_{23}=a_{32}=1$","points":0.4,"check_point":"Chia đôi đúng các hệ số chéo $-2xz \\to a_{13}=a_{31}=-1$, $+2yz \\to a_{23}=a_{32}=1$"},{"step_id":"r2","step":"Ý a: Giải phương trình đặc trưng tìm đúng 3 giá trị riêng $-1, 1, 2$","description":"Ý a: Giải phương trình đặc trưng tìm đúng 3 giá trị riêng $-1, 1, 2$ — Đa thức đặc trưng $-(\\lambda-1)(\\lambda-2)(\\lambda+1) = 0$","points":0.4,"check_point":"Đa thức đặc trưng $-(\\lambda-1)(\\lambda-2)(\\lambda+1) = 0$"},{"step_id":"r3","step":"Ý b: Tìm hệ véctơ riêng trực chuẩn và lập ma trận trực giao $P$","description":"Ý b: Tìm hệ véctơ riêng trực chuẩn và lập ma trận trực giao $P$ — $P^T P = I$ và $P^T A P = \\operatorname{diag}(-1, 1, 2)$","points":0.6,"check_point":"$P^T P = I$ và $P^T A P = \\operatorname{diag}(-1, 1, 2)$"},{"step_id":"r4","step":"Ý b: Biến đổi phần bậc nhất $B^T P$, hoàn thành bình phương, tịnh tiến và kết luận dạng chính tắc","description":"Ý b: Biến đổi phần bậc nhất $B^T P$, hoàn thành bình phương, tịnh tiến và kết luận dạng chính tắc — Thu được $-\\frac{Y_1^2}{2} + \\frac{Y_2^2}{2} + Y_3^2 = 1$ (hyperboloid một tầng)","points":0.6,"check_point":"Thu được $-\\frac{Y_1^2}{2} + \\frac{Y_2^2}{2} + Y_3^2 = 1$ (hyperboloid một tầng)"}]'::jsonb,
        '[{"question":"Tại sao phải dùng phép biến đổi TRỰC GIAO ($P^T P = I$) chứ không dùng phép chéo hóa Lagrange thông thường khi đưa mặt bậc hai về dạng chính tắc?","expected_key_points":["Phép biến đổi trực giao bảo toàn khoảng cách và góc (là phép quay hoặc quay kèm phản xạ), giữ nguyên hình dạng hình học thực sự của mặt bậc hai","Chéo hóa Lagrange làm méo tỉ lệ trục và góc giữa các trục tọa độ"]},{"question":"Nếu đổi dấu một cột của ma trận $P$ (ví dụ lấy $-e_1$ thay cho $e_1$) thì phương trình chính tắc cuối cùng có thay đổi không?","expected_key_points":["Hệ số của $y_1$ đổi dấu ($+\\sqrt{6}y_1$), nên phép tịnh tiến đổi dấu ($Y_1 = y_1 - \\frac{\\sqrt{6}}{2}$)","Hằng số khi bình phương đủ vẫn là $+\\frac{3}{2}$, do đó dạng chính tắc $-\\frac{Y_1^2}{2} + \\frac{Y_2^2}{2} + Y_3^2 = 1$ hoàn toàn bất biến"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, 'f48d6d90-095f-572e-bda7-dc0eaa0eab37'::uuid, 'DSTT-FINAL-DE1-Q06', 6, 'written',
        'Tìm định thức của ma trận X từ phương trình ma trận 2 A^T X B - C = E_3',
        'Tìm định thức của ma trận $X$, biết rằng:
$$2 \begin{bmatrix} 4 & -1 & -1 \\ 3 & 0 & 1 \\ 1 & -2 & 3 \end{bmatrix}^T X \begin{bmatrix} 2 & 0 & 2 \\ 0 & -1 & -2 \\ 1 & 1 & 0 \end{bmatrix} - \begin{bmatrix} 1 & 2 & 3 \\ 3 & 4 & -1 \\ 0 & 0 & 2 \end{bmatrix} = E_3$$
Trong đó $E_3$ là ma trận đơn vị cấp $3$.',
        '2 \begin{bmatrix} 4 & -1 & -1 \\ 3 & 0 & 1 \\ 1 & -2 & 3 \end{bmatrix}^T X \begin{bmatrix} 2 & 0 & 2 \\ 0 & -1 & -2 \\ 1 & 1 & 0 \end{bmatrix} - \begin{bmatrix} 1 & 2 & 3 \\ 3 & 4 & -1 \\ 0 & 0 & 2 \end{bmatrix} = E_3',
        null,
        1.5
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, 'f48d6d90-095f-572e-bda7-dc0eaa0eab37'::uuid, null,
        '{"solution":"Đặt $A = \\begin{bmatrix} 4 & -1 & -1 \\\\ 3 & 0 & 1 \\\\ 1 & -2 & 3 \\end{bmatrix}$, $B = \\begin{bmatrix} 2 & 0 & 2 \\\\ 0 & -1 & -2 \\\\ 1 & 1 & 0 \\end{bmatrix}$, $C = \\begin{bmatrix} 1 & 2 & 3 \\\\ 3 & 4 & -1 \\\\ 0 & 0 & 2 \\end{bmatrix}$. Phương trình viết lại là $2 A^T X B = E_3 + C$.\nTính $E_3 + C = \\begin{bmatrix} 2 & 2 & 3 \\\\ 3 & 5 & -1 \\\\ 0 & 0 & 3 \\end{bmatrix}$. Khai triển theo hàng 3: $\\det(E_3 + C) = 3 \\begin{vmatrix} 2 & 2 \\\\ 3 & 5 \\end{vmatrix} = 3(10 - 6) = 12$.\nTính $\\det(A^T) = \\det(A)$: khai triển theo hàng 2 của $A$: $\\det(A) = -3\\begin{vmatrix} -1 & -1 \\\\ -2 & 3 \\end{vmatrix} - 1\\begin{vmatrix} 4 & -1 \\\\ 1 & -2 \\end{vmatrix} = -3(-3 - 2) - (-8 + 1) = 15 + 7 = 22$.\nTính $\\det(B)$: khai triển theo cột 1 của $B$: $\\det(B) = 2\\begin{vmatrix} -1 & -2 \\\\ 1 & 0 \\end{vmatrix} + 1\\begin{vmatrix} 0 & 2 \\\\ -1 & -2 \\end{vmatrix} = 2(2) + (2) = 6$.\nLấy định thức hai vế phương trình $2 A^T X B = E_3 + C$ (lưu ý $A, B, X$ đều là ma trận vuông cấp $3$ nên $\\det(2M) = 2^3 \\det(M)$):\n$$2^3 \\det(A^T) \\det(X) \\det(B) = \\det(E_3 + C) \\iff 8 \\cdot 22 \\cdot \\det(X) \\cdot 6 = 12.$$\nSuy ra $\\det(X) = \\frac{12}{8 \\cdot 22 \\cdot 6} = \\frac{1}{88}$.\nĐáp số: $\\det(X) = \\dfrac{1}{88}$.","final_answer":"$\\det(X) = \\dfrac{1}{88}$.","topic":"Tính chất định thức và phương trình ma trận","verify_type":"determinant","source_problem":"Tìm định thức của ma trận $X$, biết rằng:\n$$2 \\begin{bmatrix} 4 & -1 & -1 \\\\ 3 & 0 & 1 \\\\ 1 & -2 & 3 \\end{bmatrix}^T X \\begin{bmatrix} 2 & 0 & 2 \\\\ 0 & -1 & -2 \\\\ 1 & 1 & 0 \\end{bmatrix} - \\begin{bmatrix} 1 & 2 & 3 \\\\ 3 & 4 & -1 \\\\ 0 & 0 & 2 \\end{bmatrix} = E_3$$\nTrong đó $E_3$ là ma trận đơn vị cấp $3$.","rubric":[{"criterion_id":"r1","description":"Chuyển vế $2 A^T X B = E_3 + C$ và tính đúng $\\det(E_3 + C) = 12$ — Cộng đúng ma trận đơn vị vào đường chéo chính của $C$ trước khi tính định thức","max_score":0.27},{"criterion_id":"r2","description":"Tính đúng $\\det(A^T) = \\det(A) = 22$ và $\\det(B) = 6$ — $\\det(A) = 22, \\det(B) = 6$","max_score":0.4},{"criterion_id":"r3","description":"Áp dụng đúng công thức $\\det(2 A^T X B) = 2^3 \\det(A^T)\\det(X)\\det(B)$ và kết luận $\\det(X) = \\frac{1}{88}$ — Không quên lũy thừa $2^3 = 8$; kết quả $\\frac{1}{88}$","max_score":0.33}]}'::jsonb,
        'Rational(1, 88)',
        '[{"step_id":"r1","step":"Chuyển vế $2 A^T X B = E_3 + C$ và tính đúng $\\det(E_3 + C) = 12$","description":"Chuyển vế $2 A^T X B = E_3 + C$ và tính đúng $\\det(E_3 + C) = 12$ — Cộng đúng ma trận đơn vị vào đường chéo chính của $C$ trước khi tính định thức","points":0.4,"check_point":"Cộng đúng ma trận đơn vị vào đường chéo chính của $C$ trước khi tính định thức"},{"step_id":"r2","step":"Tính đúng $\\det(A^T) = \\det(A) = 22$ và $\\det(B) = 6$","description":"Tính đúng $\\det(A^T) = \\det(A) = 22$ và $\\det(B) = 6$ — $\\det(A) = 22, \\det(B) = 6$","points":0.6,"check_point":"$\\det(A) = 22, \\det(B) = 6$"},{"step_id":"r3","step":"Áp dụng đúng công thức $\\det(2 A^T X B) = 2^3 \\det(A^T)\\det(X)\\det(B)$ và kết luận $\\det(X) = \\frac{1}{88}$","description":"Áp dụng đúng công thức $\\det(2 A^T X B) = 2^3 \\det(A^T)\\det(X)\\det(B)$ và kết luận $\\det(X) = \\frac{1}{88}$ — Không quên lũy thừa $2^3 = 8$; kết quả $\\frac{1}{88}$","points":0.5,"check_point":"Không quên lũy thừa $2^3 = 8$; kết quả $\\frac{1}{88}$"}]'::jsonb,
        '[{"question":"Tại sao không được viết $\\det(2 A^T X B) - \\det(C) = \\det(E_3)$ rồi giải trực tiếp từ phương trình ban đầu?","expected_key_points":["Định thức KHÔNG có tính cộng tính: nói chung $\\det(M - C) \\neq \\det(M) - \\det(C)$","Phải chuyển $C$ sang vế phải thành $E_3 + C$ rồi mới lấy định thức hai vế"]},{"question":"Vì sao hệ số $2$ khi đưa ra ngoài định thức lại thành $2^3 = 8$ chứ không phải $2$?","expected_key_points":["Nhân một ma trận cấp $n$ với hằng số $k$ đồng nghĩa với nhân cả $n$ hàng với $k$","Do đó $\\det(kM) = k^n \\det(M)$; ở đây cấp $n = 3$ nên $2^3 = 8$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    ) values (
        v_exam_id, '1ca35586-06ce-5fb4-97cb-b573cdd4b17a'::uuid, 'DSTT-FINAL-DE1-Q07', 7, 'written',
        'Chứng minh không tồn tại ma trận thực vuông cấp 3 thỏa mãn A^6 + 9E = 0',
        'Chứng minh rằng không tồn tại một ma trận thực vuông cấp $3$ thoả mãn $A^6 + 9E = 0$, trong đó $E, 0$ lần lượt là ma trận đơn vị và ma trận không có cùng cấp $3$.',
        '\nexists A \in M_3(\mathbb{R}) : A^6 + 9E_3 = 0',
        null,
        1.0
    ) on conflict (exam_id, id) do update set
        code = excluded.code,
        position = excluded.position,
        submission_type = excluded.submission_type,
        title = excluded.title,
        problem_text = excluded.problem_text,
        problem_latex = excluded.problem_latex,
        options = excluded.options,
        points = excluded.points;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    ) values (
        v_exam_id, '1ca35586-06ce-5fb4-97cb-b573cdd4b17a'::uuid, null,
        '{"solution":"Giả sử phản chứng tồn tại ma trận thực vuông cấp $3$ là $A \\in M_3(\\mathbb{R})$ thỏa mãn $A^6 + 9E = 0$.\nChuyển vế ta được $A^6 = -9E$.\nLấy định thức hai vế của đẳng thức ma trận cấp $3$: $\\det(A^6) = \\det(-9E)$.\nÁp dụng tính chất $\\det(A^k) = (\\det A)^k$ và $\\det(c E_n) = c^n$ với $n = 3$, ta có: $(\\det A)^6 = (-9)^3 \\det(E) = -729$.\nMặt khác, vì $A$ là ma trận có các phần tử thực nên $\\det A \\in \\mathbb{R}$, suy ra $(\\det A)^6 \\ge 0$. Điều này mâu thuẫn với $(\\det A)^6 = -729 < 0$.\nVậy không tồn tại ma trận thực vuông cấp $3$ thỏa mãn $A^6 + 9E = 0$ (điều phải chứng minh).\nĐáp số: Điều phải chứng minh (bằng phản chứng: $(\\det A)^6 = (-9)^3 = -729 < 0$, vô lý vì $\\det A \\in \\mathbb{R}$).","final_answer":"Điều phải chứng minh (bằng phản chứng: $(\\det A)^6 = (-9)^3 = -729 < 0$, vô lý vì $\\det A \\in \\mathbb{R}$).","topic":"Chứng minh tính chất ma trận bằng định thức (hoặc giá trị riêng)","verify_type":"condition","source_problem":"Chứng minh rằng không tồn tại một ma trận thực vuông cấp $3$ thoả mãn $A^6 + 9E = 0$, trong đó $E, 0$ lần lượt là ma trận đơn vị và ma trận không có cùng cấp $3$.","rubric":[{"criterion_id":"r1","description":"Đặt giả sử phản chứng và chuyển về $A^6 = -9E$ — Thiết lập lập luận phản chứng rõ ràng","max_score":0.25},{"criterion_id":"r2","description":"Lấy định thức hai vế, áp dụng đúng $\\det(-9E_3) = (-9)^3 = -729$ và $\\det(A^6) = (\\det A)^6$ — Chỉ đúng mũ lẻ $n = 3$ cho kết quả âm $-729$","max_score":0.5},{"criterion_id":"r3","description":"Chỉ ra mâu thuẫn $(\\det A)^6 \\ge 0$ với $\\det A \\in \\mathbb{R}$ và kết luận — Nêu rõ vai trò của giả thiết ma trận THỰC","max_score":0.25}]}'::jsonb,
        '{"exists":false,"det_rhs":"-729"}',
        '[{"step_id":"r1","step":"Đặt giả sử phản chứng và chuyển về $A^6 = -9E$","description":"Đặt giả sử phản chứng và chuyển về $A^6 = -9E$ — Thiết lập lập luận phản chứng rõ ràng","points":0.25,"check_point":"Thiết lập lập luận phản chứng rõ ràng"},{"step_id":"r2","step":"Lấy định thức hai vế, áp dụng đúng $\\det(-9E_3) = (-9)^3 = -729$ và $\\det(A^6) = (\\det A)^6$","description":"Lấy định thức hai vế, áp dụng đúng $\\det(-9E_3) = (-9)^3 = -729$ và $\\det(A^6) = (\\det A)^6$ — Chỉ đúng mũ lẻ $n = 3$ cho kết quả âm $-729$","points":0.5,"check_point":"Chỉ đúng mũ lẻ $n = 3$ cho kết quả âm $-729$"},{"step_id":"r3","step":"Chỉ ra mâu thuẫn $(\\det A)^6 \\ge 0$ với $\\det A \\in \\mathbb{R}$ và kết luận","description":"Chỉ ra mâu thuẫn $(\\det A)^6 \\ge 0$ với $\\det A \\in \\mathbb{R}$ và kết luận — Nêu rõ vai trò của giả thiết ma trận THỰC","points":0.25,"check_point":"Nêu rõ vai trò của giả thiết ma trận THỰC"}]'::jsonb,
        '[{"question":"Kết luận của bài toán còn đúng không nếu thay cấp $3$ thành cấp $2$ (hoặc thay ma trận thực thành ma trận phức)?","expected_key_points":["Với cấp $2$ (cấp chẵn), kết luận SAI: tồn tại ma trận thực, ví dụ ma trận quay $A = \\sqrt[6]{9}\\begin{pmatrix} \\cos(\\pi/6) & -\\sin(\\pi/6) \\\\ \\sin(\\pi/6) & \\cos(\\pi/6) \\end{pmatrix}$ có $A^6 = -9E_2$","Với ma trận phức cấp $3$, kết luận cũng SAI: chọn $A = \\sqrt[6]{9}\\, e^{i\\pi/6} E_3$ thì $A^6 = -9E_3$"]},{"question":"Có thể chứng minh bài toán này bằng giá trị riêng mà không dùng định thức không?","expected_key_points":["Đa thức đặc trưng của ma trận thực cấp $3$ là đa thức bậc $3$ hệ số thực nên luôn có ít nhất một nghiệm thực $\\lambda \\in \\mathbb{R}$","Nếu $Av = \\lambda v$ ($v \\neq 0$) thì $0 = (A^6 + 9E)v = (\\lambda^6 + 9)v \\Rightarrow \\lambda^6 = -9$, vô lý vì $\\lambda \\in \\mathbb{R}$"]}]'::jsonb
    ) on conflict (exam_id, question_id) do update set
        answer = excluded.answer,
        reference = excluded.reference,
        expected_answer_sympy = excluded.expected_answer_sympy,
        rubric_steps = excluded.rubric_steps,
        core_viva_prompts = excluded.core_viva_prompts;

    -- ------------------------------------------------------------------------
    -- 4. Post-seed integrity verification across all 6 shared exams
    -- ------------------------------------------------------------------------
    select id into strict v_exam_id from public.methus_exam_sessions
    where code = 'GT1-Q03-EXAM' and exam_template = 'topic' and scoring_scale = 13 and visibility = 'shared' and status = 'published';
    select count(*), coalesce(sum(points), 0) into v_cnt, v_pts_sum
    from public.methus_exam_items where exam_id = v_exam_id;
    if v_cnt <> 13 or v_pts_sum <> 13 then
        raise exception 'Seed integrity failed for GT1-Q03-EXAM: count=%, sum=% (expected 13, 13)', v_cnt, v_pts_sum;
    end if;
    select count(*) into v_invalid
    from public.methus_exam_items i
    left join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = v_exam_id and (
        k.question_id is null
        or not methus_private.exam_valid_options(i.submission_type, i.options)
        or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
    );
    if v_invalid <> 0 then
        raise exception 'Invalid options or private key detected in GT1-Q03-EXAM: % items', v_invalid;
    end if;

    select id into strict v_exam_id from public.methus_exam_sessions
    where code = 'DSTT-Q03-EXAM' and exam_template = 'topic' and scoring_scale = 13 and visibility = 'shared' and status = 'published';
    select count(*), coalesce(sum(points), 0) into v_cnt, v_pts_sum
    from public.methus_exam_items where exam_id = v_exam_id;
    if v_cnt <> 13 or v_pts_sum <> 13 then
        raise exception 'Seed integrity failed for DSTT-Q03-EXAM: count=%, sum=% (expected 13, 13)', v_cnt, v_pts_sum;
    end if;
    select count(*) into v_invalid
    from public.methus_exam_items i
    left join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = v_exam_id and (
        k.question_id is null
        or not methus_private.exam_valid_options(i.submission_type, i.options)
        or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
    );
    if v_invalid <> 0 then
        raise exception 'Invalid options or private key detected in DSTT-Q03-EXAM: % items', v_invalid;
    end if;

    select id into strict v_exam_id from public.methus_exam_sessions
    where code = 'GT1-MIDTERM-502' and exam_template = 'midterm' and scoring_scale = 30 and visibility = 'shared' and status = 'published';
    select count(*), coalesce(sum(points), 0) into v_cnt, v_pts_sum
    from public.methus_exam_items where exam_id = v_exam_id;
    if v_cnt <> 15 or v_pts_sum <> 30 then
        raise exception 'Seed integrity failed for GT1-MIDTERM-502: count=%, sum=% (expected 15, 30)', v_cnt, v_pts_sum;
    end if;
    select count(*) into v_invalid
    from public.methus_exam_items i
    left join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = v_exam_id and (
        k.question_id is null
        or not methus_private.exam_valid_options(i.submission_type, i.options)
        or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
    );
    if v_invalid <> 0 then
        raise exception 'Invalid options or private key detected in GT1-MIDTERM-502: % items', v_invalid;
    end if;

    select id into strict v_exam_id from public.methus_exam_sessions
    where code = 'DSTT-MIDTERM-501' and exam_template = 'midterm' and scoring_scale = 30 and visibility = 'shared' and status = 'published';
    select count(*), coalesce(sum(points), 0) into v_cnt, v_pts_sum
    from public.methus_exam_items where exam_id = v_exam_id;
    if v_cnt <> 15 or v_pts_sum <> 30 then
        raise exception 'Seed integrity failed for DSTT-MIDTERM-501: count=%, sum=% (expected 15, 30)', v_cnt, v_pts_sum;
    end if;
    select count(*) into v_invalid
    from public.methus_exam_items i
    left join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = v_exam_id and (
        k.question_id is null
        or not methus_private.exam_valid_options(i.submission_type, i.options)
        or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
    );
    if v_invalid <> 0 then
        raise exception 'Invalid options or private key detected in DSTT-MIDTERM-501: % items', v_invalid;
    end if;

    select id into strict v_exam_id from public.methus_exam_sessions
    where code = 'GT1-FINAL-SAMI' and exam_template = 'final' and scoring_scale = 10 and visibility = 'shared' and status = 'published';
    select count(*), coalesce(sum(points), 0) into v_cnt, v_pts_sum
    from public.methus_exam_items where exam_id = v_exam_id;
    if v_cnt <> 9 or v_pts_sum <> 10 then
        raise exception 'Seed integrity failed for GT1-FINAL-SAMI: count=%, sum=% (expected 9, 10)', v_cnt, v_pts_sum;
    end if;
    select count(*) into v_invalid
    from public.methus_exam_items i
    left join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = v_exam_id and (
        k.question_id is null
        or not methus_private.exam_valid_options(i.submission_type, i.options)
        or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
    );
    if v_invalid <> 0 then
        raise exception 'Invalid options or private key detected in GT1-FINAL-SAMI: % items', v_invalid;
    end if;

    select id into strict v_exam_id from public.methus_exam_sessions
    where code = 'DSTT-FINAL-DE1' and exam_template = 'final' and scoring_scale = 10 and visibility = 'shared' and status = 'published';
    select count(*), coalesce(sum(points), 0) into v_cnt, v_pts_sum
    from public.methus_exam_items where exam_id = v_exam_id;
    if v_cnt <> 7 or v_pts_sum <> 10 then
        raise exception 'Seed integrity failed for DSTT-FINAL-DE1: count=%, sum=% (expected 7, 10)', v_cnt, v_pts_sum;
    end if;
    select count(*) into v_invalid
    from public.methus_exam_items i
    left join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = v_exam_id and (
        k.question_id is null
        or not methus_private.exam_valid_options(i.submission_type, i.options)
        or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
    );
    if v_invalid <> 0 then
        raise exception 'Invalid options or private key detected in DSTT-FINAL-DE1: % items', v_invalid;
    end if;

end
$seed_de_gdg_exams$;
