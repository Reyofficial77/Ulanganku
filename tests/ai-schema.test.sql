-- Execute after ai-schema.sql in a disposable PostgreSQL database.
DO $$
DECLARE sid uuid; rid uuid:=gen_random_uuid(); sid2 uuid; rid2 uuid:=gen_random_uuid(); oid uuid; cid uuid; b numeric; ok boolean;
BEGIN
 INSERT INTO ai_sessions(user_id) VALUES('test-user') RETURNING id INTO sid;
 ASSERT ai_reserve(rid,'test-user',sid,'test-model',1000,100,'{}'::jsonb,'hash');
 ASSERT NOT ai_reserve(gen_random_uuid(),'test-user',sid,'test-model',1000,901,'{}'::jsonb,'hash2');
 ASSERT ai_complete_message(rid,40,0.1,10,20,'Soal','Jawaban');
 ASSERT NOT ai_complete_message(rid,40,0.1,10,20,'Soal','Jawaban');
 SELECT daily_used INTO b FROM ai_wallets WHERE user_id='test-user';
 ASSERT b=40;
 PERFORM ai_sync_wallet('test-user',3000);
 ASSERT ai_reserve(gen_random_uuid(),'test-user',sid,'test-model',3000,2000,'{}'::jsonb,'hash');
 PERFORM ai_sync_wallet('test-user',1000);
 SELECT daily_used INTO b FROM ai_wallets WHERE user_id='test-user';
 ASSERT b=0;
 INSERT INTO ai_topup_plans(code,label,credits,price_idr,enabled) VALUES('test','test',10000,10000,true);
 INSERT INTO ai_topup_orders(user_id,email,school_id,plan_code,credits,price_idr)
 VALUES('teacher','teacher@example.test','school-test','test',10000,10000) RETURNING id INTO oid;
 ASSERT ai_confirm_topup(oid,'admin');
 ASSERT NOT ai_confirm_topup(oid,'admin');
 ASSERT ai_allocate_school('school-test','teacher','owner',3000);
 ASSERT NOT ai_allocate_school('school-test','teacher','owner',8000);
 INSERT INTO ai_sessions(user_id) VALUES('teacher') RETURNING id INTO sid2;
 ASSERT ai_reserve_school(rid2,'teacher',sid2,'test-model','school-test',1000,'{}'::jsonb,'hash');
 ASSERT ai_complete_message(rid2,400,0.1,10,20,'Soal','Jawaban');
 SELECT balance INTO b FROM ai_school_allocations WHERE school_id='school-test' AND user_id='teacher';
 ASSERT b=2600;
 INSERT INTO pro_conversion_claims(user_id,email,original_order_id,original_plan,original_price_idr,school_id)
 VALUES('test-user','test@example.test','test-order','1_month',30000,'school-test') RETURNING id INTO cid;
 ASSERT ai_choose_conversion(cid,'test-user','refund');
 ASSERT NOT ai_choose_conversion(cid,'test-user','credit');
 SELECT refund_idr INTO b FROM pro_conversion_claims WHERE id=cid;
 ASSERT b=19500;
 UPDATE ai_billing_settings SET idr_per_credit=10 WHERE singleton=true;
 INSERT INTO pro_conversion_claims(user_id,email,original_order_id,original_plan,original_price_idr,school_id)
 VALUES('test-user','test@example.test','test-order-2','3_months',50000,'school-test') RETURNING id INTO cid;
 ASSERT ai_choose_conversion(cid,'test-user','credit');
 ASSERT NOT ai_choose_conversion(cid,'test-user','refund');
 SELECT paid_balance INTO b FROM ai_wallets WHERE user_id='test-user';
 ASSERT b=5000;
 FOR i IN 1..10 LOOP
   INSERT INTO ai_mcp_daily_usage(user_id,period_start,calls) VALUES('mcp-test',CURRENT_DATE,1)
   ON CONFLICT(user_id,period_start) DO UPDATE SET calls=ai_mcp_daily_usage.calls+1
   WHERE ai_mcp_daily_usage.calls<10;
 END LOOP;
 INSERT INTO ai_mcp_daily_usage(user_id,period_start,calls) VALUES('mcp-test',CURRENT_DATE,1)
 ON CONFLICT(user_id,period_start) DO UPDATE SET calls=ai_mcp_daily_usage.calls+1 WHERE ai_mcp_daily_usage.calls<10;
 SELECT calls INTO b FROM ai_mcp_daily_usage WHERE user_id='mcp-test';
 ASSERT b=10;
END $$;
