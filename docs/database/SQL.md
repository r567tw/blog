---
title: SQL
sidebar_position: 2
---
# SQL

> 以 PostgreSQL 為例

https://www.db-fiddle.com/f/7ZJKCmN3JASJyuccP2eEJ6/4

## Create
```sql
create table teams (
  id serial primary key,
  name varchar(50)
);

create table users (
  id serial primary key,
  name varchar(50),
  salary integer,
  team_id  integer,
  Foreign key (team_id) references teams(id) 
);
```

## Query
```sql
-- insert
insert into teams (name) values ('開發部');
insert into teams (name) values ('測試部');

insert into users (name,salary,team_id) values ('大黑一',122,2);
insert into users (name,salary,team_id) values ('大黑二',2000,1);
insert into users (name,salary,team_id) values ('大黑三',300,1);
-- select
select * from users;
-- where
select * from users where salary > 1000;
/*
>
>=
<=
<
**/
-- AND OR 
select * from users where salary > 100 and salary <300;
select * from users where name = '大黑一' or name = '大黑二';
-- IN NOT IN BETWEEN
select * from users where name in ('大黑一','大黑三');
select * from users where name not in ('大黑一','大黑三');
select * from users where salary between 100 and 300;
-- update
update users set name='大黑' where name = '大黑一';
-- delete
delete from users where name = '大黑二';
-- select with join
select users.*,teams.name as teamname from users join teams on (teams.id = users.team_id);
```